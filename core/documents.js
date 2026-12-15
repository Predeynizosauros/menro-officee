// core/documents.js - saved documents (inspection letters, outgoing letters, activity reports) and their signatures.
import { db } from "./firebase.js";
import { collection, onSnapshot, doc, setDoc, updateDoc, deleteDoc, getDoc, getDocs, query, where } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// ---- signatures ----
// Every document has its own list of signature blocks. A block = { label, people: [{ name, title }] }.
//   label  = printed ONCE above the names, e.g. "PREPARED by:" or "NOTED BY:" (can be empty)
//   name   = the whole name line, printed in capitals and bold, e.g. "FOR. JOHN CARLO D. MANALO"
//   title  = printed under the name, e.g. "MENRO I"
// Two people prepared a document? One "PREPARED by:" block with two names in it.
// New documents start from the defaults below. Sir JC can change the defaults on the "Signatories" page,
// and anyone writing a document can still edit its signatures on that document.
export const FOR_PERSON = { name: "FOR. JOHN CARLO D. MANALO", title: "MENRO I" };
export const SIGNATORY = { name: "JOHN CARLO D. MANALO", title: "MENRO I" };       // kept so older code that imports it still works

// The built-in defaults, used when nothing was saved on the Signatories page yet.
// locked: true = MENRO's own signature. It is FIXED: nobody can remove or change it in a document or on the Signatories page.
// If the MENRO head ever changes, edit FOR_PERSON above (one place) and every NEW document uses the new name.
export const DEFAULT_SIGS = {
  outgoing: [{ label: "", locked: true, people: [{ ...FOR_PERSON }] }],
  inspection: [{ label: "PREPARED by:", people: [{ name: "", title: "MENRO STAFF" }] }, { label: "", locked: true, people: [{ ...FOR_PERSON }] }],
  report: [{ label: "NOTED BY:", locked: true, people: [{ ...FOR_PERSON }] }]
};
const clone = x => JSON.parse(JSON.stringify(x));
const str = v => String(v || "");
const person = p => ({ name: (str(p.prefix) ? str(p.prefix) + " " : "") + str(p.name), title: str(p.title) });   // an old "prefix" joins the name line
// Cleans any list of blocks. It also accepts the older flat format { label, prefix, name, title }:
// flat blocks that follow each other with the same label become ONE block with several names.
export function normSigs(list) {
  const out = [];
  for (const b of Array.isArray(list) ? list : []) {
    if (!b || typeof b !== "object") continue;
    const label = str(b.label), nested = Array.isArray(b.people), last = out[out.length - 1];
    const people = nested ? b.people.map(person) : [person(b)];
    // MENRO's own signature is locked. Blocks saved before the "locked" flag existed are recognised by the name.
    const isFor = people.length === 1 && people[0].name.trim().toUpperCase() === FOR_PERSON.name;
    const locked = b.locked === true || (b.locked === undefined && isFor);
    if (!nested && label && last && last.label === label && !last.locked && !locked) last.people.push(...people);
    else out.push({ label, locked, people: people.length ? people : [{ name: "", title: "" }] });
  }
  return out;
}

let saved = null;                                          // the defaults saved by Sir JC (loaded once after login)
export async function loadSigDefaults() {
  try {
    const s = await getDoc(doc(db, "settings", "signatories"));
    if (!s.exists()) return;
    const d = s.data(); saved = {};
    for (const k of Object.keys(DEFAULT_SIGS)) { const list = normSigs(d[k]); if (list.length) saved[k] = list; }
  } catch (e) { /* this account cannot read it: the built-in defaults are used */ }
}
// kind = "outgoing" | "inspection" | "report". Always returns a fresh copy that is safe to edit.
export const defaultSigs = kind => {
  const list = clone((saved && saved[kind]) || DEFAULT_SIGS[kind]);
  for (const b of list) if (b.locked) b.people = [{ ...FOR_PERSON }];            // MENRO's signature always comes from the code, never from saved settings
  if (!list.some(b => b.locked)) list.push(...clone(DEFAULT_SIGS[kind].filter(b => b.locked)));
  return list;
};
export async function saveSigDefaults(defs, user) {
  const data = {};
  for (const k of Object.keys(DEFAULT_SIGS)) data[k] = normSigs(defs[k]);
  await setDoc(doc(db, "settings", "signatories"), { ...data, updatedBy: user.name, updatedAt: new Date().toISOString() });
  saved = data;
}
// Documents saved before this feature have no signature list. They get what they always printed,
// so an old document never changes when the defaults change later.
export function legacySigs(kind, d = {}) {
  if (kind === "inspection") return [{ label: "PREPARED by:", people: [{ name: str(d.prep), title: str(d.preptitle) }] }, { label: "", locked: true, people: [{ ...FOR_PERSON }] }];
  if (kind === "report") return [{ label: "NOTED BY:", locked: true, people: [{ ...FOR_PERSON }] }];
  return [{ label: "", locked: true, people: [{ ...FOR_PERSON }] }];
}

// ---- whose document is it? ----
// Jayson and CJ do the same work, but each one only works on the documents he created himself.
// A document made by someone else (Sir JC) or saved long ago has no inspector as owner, so either of them can work on it.
// Sir JC and Jean are not limited: this only applies to the "archiving" role.
const INSPECTORS = ["Jayson", "CJ"];
export const canWorkOn = (d, user) =>
  user.role !== "archiving" || !INSPECTORS.includes(d.createdBy) || d.createdBy === user.name;

// ---- inspection letter stages ----
// Only INSPECTION documents have a stage. The stage lives on the document itself (not inside data):
//   stage        = where the letter is now
//   stageNote    = Sir JC's note, only while the stage is "Returned"
//   stageHistory = [{ from, to, by, at, note }] one entry per move
// A document saved before this feature has no stage; it counts as "Drafting" until it is sent to MENRO.
//
//   Drafting (Jayson or CJ) -> For MENRO (Sir JC) -> For Admin (Jean) -> For Mayor (the same person) -> Sent -> archived (Jean)
//                              |
//                              +-> Returned (fixed by the person who made it) -> For MENRO again
export const STAGE_LABEL = {
  Drafting: "Drafting",
  "For MENRO": "For MENRO checking",
  Returned: "Returned for fixes",
  "For Admin": "For admin (Jean)",
  "For Mayor": "For Mayor's Office copy",
  Sent: "Copy sent to Mayor's Office"
};
// who may do each move (by role). The Firestore rules enforce the same thing on the server.
const FLOW = [
  { from: ["Drafting", "Returned"], to: "For MENRO", roles: ["archiving"] },
  { from: ["For MENRO"], to: "Returned", roles: ["menro"] },
  { from: ["For MENRO"], to: "For Admin", roles: ["menro"] },
  { from: ["For Admin"], to: "For Mayor", roles: ["approval"] },
  { from: ["For Mayor"], to: "Sent", roles: ["archiving"] }
];
// Moves a document to its next stage. It re-reads the document first, so a stale screen cannot move it twice.
// Throws Error("not-allowed-now") when that move is not allowed for this person from the stage it is really in,
// and Error("not-yours") when it is another inspector's document.
export async function moveStage(d, to, user, note = "") {
  const ref = doc(db, "documents", d.id), snap = await getDoc(ref);
  if (!snap.exists()) throw new Error("This document no longer exists.");
  const cur = snap.data(), from = cur.stage || "Drafting";
  if (!canWorkOn(cur, user)) throw new Error("not-yours");
  if (!FLOW.some(f => f.to === to && f.from.includes(from) && f.roles.includes(user.role))) throw new Error("not-allowed-now");
  const now = new Date().toISOString(), text = str(note).trim().slice(0, 500);
  await updateDoc(ref, {
    stage: to,
    stageNote: to === "Returned" ? text : "",
    stageHistory: [...(Array.isArray(cur.stageHistory) ? cur.stageHistory : []), { from, to, by: user.name, at: now, note: text }],
    updatedBy: user.name, updatedAt: now
  });
}

// Jean archives an inspection letter once its copy has been sent to the Mayor's Office.
// This only marks the inspection letter. The incoming letter it is linked to (if any) is archived separately.
// It re-reads the document first, like moveStage, so a stale screen cannot archive it twice.
export async function archiveDocument(d, user) {
  if (user.role !== "approval") throw new Error("not-allowed-now");
  const ref = doc(db, "documents", d.id), snap = await getDoc(ref);
  if (!snap.exists()) throw new Error("This document no longer exists.");
  const cur = snap.data();
  if (cur.stage !== "Sent" || cur.archived) throw new Error("not-allowed-now");
  const now = new Date().toISOString();
  await updateDoc(ref, { archived: true, archivedBy: user.name, archivedAt: now, updatedBy: user.name, updatedAt: now });
}

export function watchDocuments(ok, fail) {
  return onSnapshot(collection(db, "documents"), s => {
    const list = s.docs.map(d => ({ ...d.data(), id: d.id }));
    list.sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")));
    ok(list);
  }, fail || console.error);
}

// Saves a new document, or updates the one being edited. Returns its id.
// Editing never touches the stage or the task link; only moveStage() changes the stage.
// taskId = the task this document was made for (optional). It is written once, when the document is created,
// and only when there is one, so documents without a task look exactly as before.
export async function saveDocument({ id, kind, letterId, taskId, title, data }, user) {
  const now = new Date().toISOString(), clean = JSON.parse(JSON.stringify(data));
  if (id) { await updateDoc(doc(db, "documents", id), { letterId: letterId || "", title, data: clean, updatedBy: user.name, updatedAt: now }); return id; }
  const nid = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const stage = kind === "inspection" ? { stage: "Drafting", stageNote: "", stageHistory: [] } : {};
  const task = taskId ? { taskId } : {};
  await setDoc(doc(db, "documents", nid), { kind, letterId: letterId || "", ...task, title, data: clean, ...stage, createdBy: user.name, createdAt: now, updatedBy: user.name, updatedAt: now });
  return nid;
}

// Photos of a report live in their own records (one picture each), so a report never gets too big to save.
export async function loadPhotos(docId) {
  const s = await getDocs(query(collection(db, "reportPhotos"), where("docId", "==", docId)));
  return s.docs.map(d => ({ key: d.data().key, data: d.data().data }));
}
export async function savePhoto(docId, p, user) {
  await setDoc(doc(db, "reportPhotos", docId + "_" + p.key), { docId, key: p.key, data: p.data, createdBy: user.name, createdAt: new Date().toISOString() });
}
export const deletePhoto = (docId, key) => deleteDoc(doc(db, "reportPhotos", docId + "_" + key));