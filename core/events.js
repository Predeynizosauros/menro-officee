// core/events.js - the shared schedule (calendar entries) in Firestore.
import { db } from "./firebase.js";
import { collection, onSnapshot, doc, setDoc, updateDoc, deleteDoc } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// "head" is kept as the stored value so older schedule data still fits. It is SHOWN as "MENRO".
export const TYPE_LABEL = { head: "MENRO", department: "Department Activity", shared: "Shared Activity" };
const refuse = () => Object.assign(new Error("Your account is not allowed to do that."), { code: "permission-denied" });

export function watchEvents(ok, fail) {
  return onSnapshot(collection(db, "events"), s => ok(s.docs.map(d => ({ ...d.data(), id: d.id }))), fail || console.error);
}
// Sir JC can edit everything. Jean can edit only the entries she created.
export const canEditEvent = (e, u) => u.role === "menro" || (u.role === "approval" && e.createdByEmail === u.email);
export const canAddEvent = u => u.role === "menro" || u.role === "approval";

export async function saveEvent(rec, user, id) {
  const now = new Date().toISOString();
  if (id) return updateDoc(doc(db, "events", id), { ...rec, updatedBy: user.name, updatedAt: now });
  if (!canAddEvent(user)) throw refuse();
  const nid = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  return setDoc(doc(db, "events", nid), { ...rec, createdBy: user.name, createdByEmail: user.email, createdAt: now, updatedBy: user.name, updatedAt: now });
}
export async function deleteEvent(id, user) {
  if (user.role !== "menro") throw refuse();
  return deleteDoc(doc(db, "events", id));
}
