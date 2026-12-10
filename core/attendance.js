// core/attendance.js - workers and their daily attendance (Landfill 1, Landfill 2, Street sweepers).
// No salaries or pay rates are kept here: only who worked, so payroll can be prepared from the summary.
import { db } from "./firebase.js";
import { collection, onSnapshot, doc, getDoc, setDoc, updateDoc, getDocs, query, where } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

export const SITES = [{ k: "l1", name: "Landfill 1" }, { k: "l2", name: "Landfill 2" }, { k: "ss", name: "Street sweepers" }];
// v = how many days each mark counts for in the summary (Late counts as a full day, Half-day as half). Change here if the office decides otherwise.
export const STATUS = [{ c: "P", t: "Present", v: 1 }, { c: "L", t: "Late", v: 1 }, { c: "H", t: "Half-day", v: 0.5 }, { c: "A", t: "Absent", v: 0 }, { c: "V", t: "On leave / day off", v: 0 }];
export const siteName = k => (SITES.find(s => s.k === k) || {}).name || k;
export const canUseAttendance = u => u.role === "menro" || u.role === "attendance";
export const todayPH = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });
const refuse = () => Object.assign(new Error("Your account is not allowed to do that."), { code: "permission-denied" });

export function watchWorkers(ok, fail) {
  return onSnapshot(collection(db, "workers"), s => {
    const l = s.docs.map(d => ({ ...d.data(), id: d.id }));
    l.sort((a, b) => String(a.name).localeCompare(String(b.name)));
    ok(l);
  }, fail || console.error);
}
export async function addWorker(name, site, user) {
  if (!canUseAttendance(user)) throw refuse();
  const now = new Date().toISOString(), id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  await setDoc(doc(db, "workers", id), { name, site, active: true, createdBy: user.name, createdAt: now, updatedBy: user.name, updatedAt: now });
}
export async function setWorker(id, fields, user) {
  if (!canUseAttendance(user)) throw refuse();
  await updateDoc(doc(db, "workers", id), { ...fields, updatedBy: user.name, updatedAt: new Date().toISOString() });
}
// One record per site per day: { site, date, marks: { workerId: "P" | "L" | "H" | "A" | "V" } }
export async function getDay(site, date) { const s = await getDoc(doc(db, "attendance", site + "_" + date)); return s.exists() ? s.data() : null; }
export async function saveDay(site, date, marks, user) {
  if (!canUseAttendance(user)) throw refuse();
  await setDoc(doc(db, "attendance", site + "_" + date), { site, date, marks, updatedBy: user.name, updatedAt: new Date().toISOString() });
}
export async function getRange(from, to) {
  const s = await getDocs(query(collection(db, "attendance"), where("date", ">=", from), where("date", "<=", to)));
  return s.docs.map(d => d.data());
}