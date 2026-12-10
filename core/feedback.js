// core/feedback.js - anonymous client satisfaction ratings (stars).
// Ratings and comments are kept in two places on purpose: the numbers can be read by the TV account,
// the free-text comments can only be read by Sir JC.
import { db } from "./firebase.js";
import { collection, doc, writeBatch, getDocs, onSnapshot, query, where } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

export const SERVICES = ["Request", "Permit", "Inspection", "Complaint", "Other"];
export const ASPECTS = [{ k: "courtesy", t: "Courtesy of staff" }, { k: "speed", t: "Speed of service" }, { k: "clarity", t: "Clarity of information" }];
export const LABELS = ["", "Very dissatisfied", "Dissatisfied", "Neutral", "Satisfied", "Very satisfied"];
export const canRate = u => u.role === "receiving" || u.role === "menro";
export const todayPH = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });
const star = v => Number.isInteger(v) && v >= 1 && v <= 5;

// Saves one client's rating (and the comment, if there is one) in a single step. No name or contact is stored.
export async function submitFeedback(f, user) {
  if (!canRate(user)) throw Object.assign(new Error("Your account is not allowed to do that."), { code: "permission-denied" });
  if (!star(f.overall)) throw new Error("Please choose 1 to 5 stars first.");
  const now = new Date().toISOString(), date = todayPH(), id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const rec = { overall: f.overall, service: f.service || "", date, createdAt: now, createdBy: user.name };
  for (const a of ASPECTS) if (star(f[a.k])) rec[a.k] = f[a.k];
  const batch = writeBatch(db);
  batch.set(doc(db, "feedback", id), rec);
  if (f.comment && f.comment.trim()) batch.set(doc(db, "feedbackComments", id), { text: f.comment.trim().slice(0, 500), date, createdAt: now });
  await batch.commit();
}
const range = (col, from, to) => getDocs(query(collection(db, col), where("date", ">=", from), where("date", "<=", to))).then(s => s.docs.map(d => ({ ...d.data(), id: d.id })));
export const getFeedback = (from, to) => range("feedback", from, to);
export const getComments = (from, to) => range("feedbackComments", from, to);
// Live ratings from a start date on (used by the TV).
export function watchFeedbackFrom(from, ok, fail) {
  return onSnapshot(query(collection(db, "feedback"), where("date", ">=", from)), s => ok(s.docs.map(d => ({ ...d.data(), id: d.id }))), fail || console.error);
}

// Averages, how many gave each star, and the same per service.
export function summarize(list) {
  const avg = k => { const v = list.map(x => x[k]).filter(x => x > 0); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0; };
  return { n: list.length, overall: avg("overall"), courtesy: avg("courtesy"), speed: avg("speed"), clarity: avg("clarity"), dist: [5, 4, 3, 2, 1].map(s => list.filter(x => x.overall === s).length) };
}
// Stars filled to the exact average (for example 4.6 fills 92%).
export const starsHtml = avg => `<span class="stars" style="--p:${Math.max(0, Math.min(100, avg / 5 * 100)).toFixed(1)}%">★★★★★<i>★★★★★</i></span>`;