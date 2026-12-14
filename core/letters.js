// core/letters.js - the letter records and the rules about them.
import { db } from "./firebase.js";
import { collection, onSnapshot, doc, getDoc, setDoc, updateDoc } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

export const STATUSES = ["For Review", "For Inspection", "Done", "Archive"];
export const PEOPLE = ["CJ", "Zeus", "Alan", "Jason", "Jean", "Raiza", "Sir JC"];

// Jayson and CJ do the same work, so a letter has to reach the right one.
// A letter is "mine" when its holder is my name, or when nobody has it yet (Unassigned).
// The list above spells Jayson as "Jason", so for Jayson both spellings count.
export const isMine = (l, user) => {
  const holder = l.holder || "Unassigned";
  if (holder === "Unassigned") return true;
  const names = user.name === "Jayson" ? ["Jayson", "Jason"] : [user.name];
  return names.includes(holder);
};

// Which statuses each role may set.
// Only Jean (approval) can set Archive, and only when the letter is Done. Sir JC cannot set Archive.
// (The Firestore rules enforce the same thing on the server.)
const ALLOWED = { archiving: ["For Inspection", "Done"], receiving: [] };
export const canSetStatus = (role, from, to) => {
  if (role === "menro") return STATUSES.includes(to) && to !== "Archive";
  if (role === "approval") return to === "Archive" && from === "Done";
  return (ALLOWED[role] || []).includes(to) && from !== "Archive";
};

// Live list of all letters, newest first. Returns a function that stops listening.
// Letters that were deleted (soft delete) are left out, so they disappear from every page.
export function watchLetters(ok, fail) {
  return onSnapshot(collection(db, "letters"), snap => {
    const list = snap.docs.map(d => ({ ...d.data(), id: d.id })).filter(l => !l.deleted);
    list.sort((a, b) => String(b.receivedAt || b.received || "").localeCompare(String(a.receivedAt || a.received || "")));
    ok(list);
  }, fail || console.error);
}

// One-time copy of the letters saved in this browser by the OLD app (key menro-office-v1).
// Nothing is deleted from the browser, and letters already uploaded are skipped.
const OLD = { "Received": "For Review", "For inspection": "For Inspection", "Ongoing": "For Inspection", "Done": "Done", "Released": "Archive" };
export async function importOld(by) {
  const raw = localStorage.getItem("menro-office-v1");
  if (!raw) return { none: true, added: 0, skipped: 0 };
  const old = (JSON.parse(raw).letters || []).filter(l => l && l.id != null);
  const now = new Date().toISOString();
  let added = 0, skipped = 0;
  for (const l of old) {
    const ref = doc(db, "letters", String(l.id));
    if ((await getDoc(ref)).exists()) { skipped++; continue; }
    const { id, due, ...rest } = l;
    const status = STATUSES.includes(l.status) ? l.status : (OLD[l.status] || "For Review");
    const history = (Array.isArray(l.history) ? l.history : []).concat(
      { at: now, by, from: l.status || "", to: status, note: "Imported from the old system" });
    await setDoc(ref, JSON.parse(JSON.stringify({
      ...rest, status, history,
      signatory: l.signatory || "", receivedAt: l.receivedAt || l.received || "",
      createdBy: l.createdBy || "Imported", createdAt: now, updatedBy: by, updatedAt: now
    })));
    added++;
  }
  return { added, skipped };
}

// ================= Round 2: the workflow =================
export const TYPES = ["Inspection", "Permit", "Complaint", "Request", "Notice of Meeting", "Other"];

// Who may do what (the Firestore rules enforce the same on the server).
// assign = change who has the letter. Sir JC and Jean (his secretary) can both do it.
const CAN = { assign: ["menro", "approval"], forward: ["approval"], ret: ["menro"], del: ["menro"] };
export const permit = (action, role) => (CAN[action] || []).includes(role);
const refuse = () => Object.assign(new Error("Your account is not allowed to do that."), { code: "permission-denied" });

const hist = l => (Array.isArray(l.history) ? l.history : []);

// A letter counts as "forwarded to MENRO" if Jean's last move was Forward and Sir JC has not returned it since.
export function isForwarded(l) {
  const last = hist(l).filter(e => e.type === "Forwarded to MENRO" || e.type === "Returned for processing").pop();
  return !!last && last.type === "Forwarded to MENRO";
}

// Jem registers a letter. The time is taken here, once, and never changed afterwards.
export async function registerLetter(f, user) {
  if (user.role !== "receiving") throw refuse();
  const now = new Date().toISOString();
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  await setDoc(doc(db, "letters", id), {
    subject: f.subject, from: f.from, signatory: f.signatory || "", type: f.type, ref: f.ref || "", remarks: f.remarks || "",
    holder: "Unassigned", status: "For Review", receivedAt: now,
    createdBy: user.name, createdAt: now, updatedBy: user.name, updatedAt: now,
    history: [{ at: now, by: user.name, type: "Registered", from: "", to: "For Review", note: "" }]
  });
  return id;
}

// Every change updates the SAME letter and adds one line to its history.
async function patch(l, fields, entry, user) {
  const now = new Date().toISOString();
  await updateDoc(doc(db, "letters", String(l.id)), {
    ...fields, history: [...hist(l), { at: now, by: user.name, from: "", to: "", note: "", ...entry }],
    updatedBy: user.name, updatedAt: now
  });
}
export async function setStatus(l, to, user) {
  if (!canSetStatus(user.role, l.status, to)) throw refuse();
  return patch(l, { status: to }, { type: to === "Archive" ? "Archive authorized" : "Status changed", from: l.status, to }, user);
}
export async function assign(l, who, user) {
  if (!permit("assign", user.role)) throw refuse();
  return patch(l, { holder: who }, { type: "Assigned", from: l.holder || "Unassigned", to: who }, user);
}
export async function forward(l, user) {
  if (!permit("forward", user.role)) throw refuse();
  return patch(l, {}, { type: "Forwarded to MENRO", to: "MENRO" }, user);
}
// Sir JC sends the letter back to Admin (Jean), so she can track it and change where it is.
export async function returnToJean(l, user) {
  if (!permit("ret", user.role)) throw refuse();
  return patch(l, {}, { type: "Returned for processing", to: "Admin" }, user);
}

// Soft delete: the letter is only marked as deleted, so it disappears from every list
// but stays in the database (with a history line) and can be brought back later.
export async function deleteLetter(l, user) {
  if (!permit("del", user.role)) throw refuse();
  return patch(l, { deleted: true, deletedBy: user.name, deletedAt: new Date().toISOString() }, { type: "Deleted" }, user);
}