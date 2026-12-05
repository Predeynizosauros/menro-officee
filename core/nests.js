// core/nests.js - turtle nest monitoring: the records and the hatching countdown.
import { db } from "./firebase.js";
import { collection, onSnapshot, doc, setDoc, updateDoc, deleteDoc } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { photoStore } from "./photostore.js";

export const DEFAULT_DAYS = 100;                               // days from the report date to the expected hatch (editable per nest)
export const nestPhotos = photoStore("nestPhotos");
const TZ = "Asia/Manila";
export const todayPH = () => new Date().toLocaleDateString("en-CA", { timeZone: TZ });
const addDays = (s, n) => { const d = new Date(s + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const diff = (a, b) => Math.round((new Date(a + "T00:00:00Z") - new Date(b + "T00:00:00Z")) / 864e5);
export const fmtDay = s => s ? new Date(s + "T00:00:00Z").toLocaleDateString("en-PH", { timeZone: "UTC", year: "numeric", month: "short", day: "numeric" }) : "—";
const refuse = () => Object.assign(new Error("Your account is not allowed to do that."), { code: "permission-denied" });
export const canEditNest = u => u.role === "menro" || u.role === "archiving";

// Everything the screens need to show for one nest.
export function nestInfo(n) {
  const total = Math.max(1, parseInt(n.days, 10) || DEFAULT_DAYS), start = n.reportedOn || todayPH();
  const hatch = addDays(start, total), t = todayPH();
  const day = Math.max(0, diff(t, start)), left = diff(hatch, t), pct = Math.min(100, Math.round(day / total * 100));
  let phase, label;
  if (n.status === "Hatched") { phase = "Hatched"; label = "Hatched" + (n.hatchedOn ? " on " + fmtDay(n.hatchedOn) : ""); }
  else if (n.status === "Did not hatch") { phase = label = "Did not hatch"; }
  else if (left < 0) { phase = "Overdue"; label = "Overdue by " + (-left) + (left === -1 ? " day" : " days"); }
  else if (left === 0) { phase = "Due today"; label = "Expected to hatch today"; }
  else { phase = left <= 7 ? "Hatching soon" : "Incubating"; label = left + (left === 1 ? " day left" : " days left"); }
  return { total, hatch, day, left, pct, phase, label, active: n.status !== "Hatched" && n.status !== "Did not hatch" };
}

export function watchNests(ok, fail) {
  return onSnapshot(collection(db, "nests"), s => ok(s.docs.map(d => ({ ...d.data(), id: d.id }))), fail || console.error);
}
const hist = n => (Array.isArray(n.history) ? n.history : []);
export async function createNest(f, user) {
  if (!canEditNest(user)) throw refuse();
  const now = new Date().toISOString(), id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  await setDoc(doc(db, "nests", id), { ...f, status: "Incubating", createdBy: user.name, createdAt: now, updatedBy: user.name, updatedAt: now,
    history: [{ at: now, by: user.name, type: "Reported", from: "", to: "Incubating", note: f.location || "" }] });
  return id;
}
export async function updateNest(n, fields, entry, user) {
  if (!canEditNest(user)) throw refuse();
  const now = new Date().toISOString();
  await updateDoc(doc(db, "nests", n.id), { ...fields, updatedBy: user.name, updatedAt: now,
    history: [...hist(n), { at: now, by: user.name, from: "", to: "", note: "", ...entry }] });
}
export async function deleteNest(n, user) {
  if (user.role !== "menro") throw refuse();
  await nestPhotos.removeAll(n.id);
  await deleteDoc(doc(db, "nests", n.id));
}