// core/feedback.js - anonymous client satisfaction (the Sariaya Client Satisfaction Measurement form, CSM).
// What is saved, and who can read it:
//   feedback          the numbers only (client type, CC answers, SQD0-SQD8, overall). The TV account can read these.
//   feedbackComments  the personal part (suggestion, email, phone, sex, age, region). Only Sir JC can read these.
// No name is ever asked.
import { db } from "./firebase.js";
import { collection, doc, writeBatch, getDocs, onSnapshot, query, where } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

export const SERVICES = ["Request", "Permit", "Inspection", "Complaint", "Other"];
export const canRate = u => u.role === "receiving" || u.role === "menro" || u.role === "public";
export const todayPH = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });

// ---- the questions, word for word from the paper form ----
export const CLIENT_TYPES = [{ id: "citizen", t: "Mamamayan" }, { id: "business", t: "Negosyo" }, { id: "gov", t: "Gobyerno (Empleyado o Ahensya)" }];
export const SEX = [{ id: "M", t: "Lalaki" }, { id: "F", t: "Babae" }];
export const CC1 = [
  { id: 1, t: "Alam ko ang CC at nakita ko ito sa napuntahang opisina" },
  { id: 2, t: "Alam ko ang CC ngunit hindi ko ito nakita sa pinuntahang opisina" },
  { id: 3, t: "Nalaman ko ang CC nang makita ko ito sa napuntahang opisina" },
  { id: 4, t: "Hindi ko alam kung ano ang CC at wala akong nakita sa napuntahang opisina", hint: "Kapag ito ang sagot mo, N/A na ang CC2 at CC3." }
];
export const CC2 = [{ id: 1, t: "Madaling makita" }, { id: 2, t: "Medyo madaling makita" }, { id: 3, t: "Mahirap makita" }, { id: 4, t: "Hindi makita" }, { id: 5, t: "N/A" }];
export const CC3 = [{ id: 1, t: "Sobrang nakatulong" }, { id: 2, t: "Nakatulong naman" }, { id: 3, t: "Hindi nakatulong" }, { id: 4, t: "N/A" }];
// na: true = the client may tick N/A (the form says so for SQD5, when the service was free)
export const SQD = [
  { t: "Nasiyahan ako sa serbisyo na aking natanggap sa napuntahan na tanggapan.", short: "Nasiyahan sa serbisyo" },
  { t: "Makatwiran ang oras na aking ginugol para sa pagproseso ng aking transaksyon.", short: "Makatwirang oras" },
  { t: "Ang opisina ay sumusunod sa mga kinakailangang dokumento at mga hakbang batay sa impormasyong ibinigay.", short: "Sumusunod sa mga kinakailangan" },
  { t: "Ang mga hakbang sa pagproseso, kasama na ang pagbayad ay madali at simple lamang.", short: "Madali at simple ang proseso" },
  { t: "Mabilis at madali akong nakahanap ng impormasyon tungkol sa aking transaksyon mula sa opisina o sa website nito.", short: "Madaling makahanap ng impormasyon" },
  { t: "Nagbayad ako ng makatwirang halaga para sa aking transaksyon.", note: "(Kung ang serbisyo ay ibinigay ng libre, piliin ang N/A.)", short: "Makatwirang bayad", na: true },
  { t: "Pakiramdam ko ay patas ang opisina sa lahat, o \"walang palakasan\", sa aking transaksyon.", short: "Patas sa lahat" },
  { t: "Magalang akong trinato ng mga tauhan, at (kung sakali ako ay humingi ng tulong) alam ko na sila ay handang tumulong sa akin.", short: "Magalang ang mga tauhan" },
  { t: "Nakuha ko ang kinakailangan ko mula sa tanggapan ng gobyerno, kung tinanggihan man, ito ay sapat na ipinaliwanag sa akin.", short: "Nakuha ang kailangan" }
];
// the 5 faces on the form, best first. v = the score saved (5 is best)
export const FACES = [
  { v: 5, e: "\u{1F604}", t: "Labis na sumasangayon" }, { v: 4, e: "\u{1F642}", t: "Sumasangayon" }, { v: 3, e: "\u{1F610}", t: "Walang kinikilingan" },
  { v: 2, e: "\u{1F641}", t: "Hindi sumasangayon" }, { v: 1, e: "\u{1F61F}", t: "Lubos na hindi sumasangayon" }
];
export const LABELS = ["", "Lubos na hindi sumasangayon", "Hindi sumasangayon", "Walang kinikilingan", "Sumasangayon", "Labis na sumasangayon"];
// kept for the older ratings (before the CSM form), so old results still show
export const ASPECTS = [{ k: "courtesy", t: "Courtesy of staff" }, { k: "speed", t: "Speed of service" }, { k: "clarity", t: "Clarity of information" }];

const whole = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;

// Saves one client's answers in a single step.
export async function submitFeedback(f, user) {
  if (!canRate(user)) throw Object.assign(new Error("Your account is not allowed to do that."), { code: "permission-denied" });
  if (!CLIENT_TYPES.some(c => c.id === f.clientType)) throw new Error("Pumili ng Uri ng Kliyente.");
  if (!whole(f.cc1, 1, 4) || !whole(f.cc2, 1, 5) || !whole(f.cc3, 1, 4)) throw new Error("Sagutan ang CC1, CC2 at CC3.");
  const sqd = {}, answers = [];
  SQD.forEach((q, i) => {
    const v = f.sqd && f.sqd[i];
    if (!(whole(v, 1, 5) || (q.na && v === 0))) throw new Error("Sagutan ang SQD" + i + ".");
    sqd["sqd" + i] = v; if (v > 0) answers.push(v);
  });
  const avg = Math.round(answers.reduce((a, b) => a + b, 0) / answers.length * 100) / 100;
  const overall = Math.max(1, Math.min(5, Math.round(avg)));                 // whole stars for the TV and the star chart
  const now = new Date().toISOString(), date = todayPH(), id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const rec = { overall, avg, clientType: f.clientType, service: f.service || "", cc1: f.cc1, cc2: f.cc2, cc3: f.cc3, sqd, date, createdAt: now, createdBy: user.name };
  const priv = { text: String(f.comment || "").trim().slice(0, 500), date, createdAt: now };
  const age = parseInt(f.age, 10); if (whole(age, 0, 120)) priv.age = age;
  if (f.sex === "M" || f.sex === "F") priv.sex = f.sex;
  for (const [k, max] of [["phone", 30], ["email", 100], ["region", 100]]) { const v = String(f[k] || "").trim().slice(0, max); if (v) priv[k] = v; }
  const batch = writeBatch(db);
  batch.set(doc(db, "feedback", id), rec);
  batch.set(doc(db, "feedbackComments", id), priv);
  await batch.commit();
}
const range = (col, from, to) => getDocs(query(collection(db, col), where("date", ">=", from), where("date", "<=", to))).then(s => s.docs.map(d => ({ ...d.data(), id: d.id })));
export const getFeedback = (from, to) => range("feedback", from, to);
export const getComments = (from, to) => range("feedbackComments", from, to);
// Live ratings from a start date on (used by the TV).
export function watchFeedbackFrom(from, ok, fail) {
  return onSnapshot(query(collection(db, "feedback"), where("date", ">=", from)), s => ok(s.docs.map(d => ({ ...d.data(), id: d.id }))), fail || console.error);
}

const mean = vals => { const v = vals.filter(x => x > 0); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0; };
// Averages and how many gave each star (the star is the rounded average of SQD0-SQD8; older ratings used 1-5 stars directly).
export function summarize(list) {
  const score = x => (typeof x.avg === "number" && x.avg > 0 ? x.avg : x.overall);
  return { n: list.length, overall: mean(list.map(score)), courtesy: mean(list.map(x => x.courtesy)), speed: mean(list.map(x => x.speed)), clarity: mean(list.map(x => x.clarity)),
    dist: [5, 4, 3, 2, 1].map(s => list.filter(x => x.overall === s).length) };
}
// Per statement (SQD0-SQD8): how many answered, the average, and how many agreed (4 or 5).
export function sqdStats(list) {
  return SQD.map((q, i) => { const v = list.map(x => x.sqd && x.sqd["sqd" + i]).filter(x => x > 0), n = v.length;
    return { n, avg: n ? v.reduce((a, b) => a + b, 0) / n : 0, agree: n ? v.filter(x => x >= 4).length / n * 100 : 0 }; });
}
// Share of all SQD answers that were "Sumasangayon" or "Labis na sumasangayon" (N/A left out).
export function satisfiedPct(list) {
  let a = 0, n = 0;
  list.forEach(x => { if (x.sqd) SQD.forEach((q, i) => { const v = x.sqd["sqd" + i]; if (v > 0) { n++; if (v >= 4) a++; } }); });
  return n ? a / n * 100 : 0;
}
export const ageGroup = a => a < 18 ? "17 pababa" : a <= 30 ? "18-30" : a <= 45 ? "31-45" : a <= 60 ? "46-60" : "61 pataas";
export const AGE_GROUPS = ["17 pababa", "18-30", "31-45", "46-60", "61 pataas"];
// Stars filled to the exact average (for example 4.6 fills 92%).
export const starsHtml = avg => `<span class="stars" style="--p:${Math.max(0, Math.min(100, avg / 5 * 100)).toFixed(1)}%">★★★★★<i>★★★★★</i></span>`;

// Sir JC removes one rating (for example a fake or test one). Both parts go in one step.
export async function deleteFeedback(id, user) {
  if (user.role !== "menro") throw Object.assign(new Error("Your account is not allowed to do that."), { code: "permission-denied" });
  const batch = writeBatch(db);
  batch.delete(doc(db, "feedback", id));
  batch.delete(doc(db, "feedbackComments", id));
  await batch.commit();
}