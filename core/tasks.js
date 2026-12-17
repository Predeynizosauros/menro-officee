// core/tasks.js - the task flow: Sir JC makes a task, Jean monitors it, the assigned person does it,
// Sir JC checks it, Jean archives it. Same idea as the inspection letters in core/documents.js.
//
// The data lives in its own Firestore collection, "taskFlow". It does NOT touch letters or documents.
// (The old "tasks" collection name is skipped on purpose, in case anything was ever saved there.)
import { db } from "./firebase.js";
import { collection, onSnapshot, doc, setDoc, updateDoc, getDoc, query, where, arrayUnion } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { softDelete } from "./trash.js";

const COL = "taskFlow";
const str = v => String(v || "");

// Every operational office account can receive a task. TV and receiving/Jem are excluded.
export const ASSIGNEES = ["Sir JC", "Jean", "Raiza", "Jayson", "CJ", "Alan", "Zeus"];

// The document a task may need. Sir JC picks it when he makes the task (optional).
// DOC_TYPES = the choices (key -> label). DOC_KIND = the "kind" the saved document has in the documents collection.
export const DOC_TYPES = { inspection: "Inspection letter", outgoing: "Outgoing letter", report: "Activity report" };
export const DOC_KIND = { inspection: "inspection", outgoing: "other", report: "report" };

// ---- stages ----
//   Monitoring (Jean) -> With assignee -> Monitoring (assignee tapped "Report done")
//   Monitoring -> For checking (Sir JC) -> For archiving (Jean) -> Archived
//                   |
//                   +-> Returned (Sir JC's note, waits for Jean) -> With assignee -> Monitoring -> For checking again
//
// A new task starts at Monitoring: Sir JC makes it and it goes straight to Jean.
//   stage        = where the task is now
//   stageNote    = Sir JC's note. It stays while the task is Returned and while it is back with the assignee.
//   stageHistory = [{ from, to, by, at, note }], one entry per move, never edited
//   comments     = [{ by, at, text }], added one at a time
//   docType      = the document the task needs ("inspection", "outgoing", "report", or "" for none)
export const STAGE_LABEL = {
  Monitoring: "Monitoring (Approval)",
  "With assignee": "With the assigned person",
  "For checking": "For MENRO checking",
  Returned: "Returned for fixes",
  "For archiving": "For archiving (Approval)",
  Archived: "Archived"
};

// who may do each move. `assignee: true` means "only the person the task is assigned to".
// The Firestore rules must say the same thing (they are the real lock, this is the friendly one).
const FLOW = [
  { from: ["Monitoring", "Returned"], to: "With assignee", roles: ["approval"] },
  { from: ["With assignee"], to: "Monitoring", assignee: true },
  { from: ["Monitoring"], to: "For checking", roles: ["approval"] },
  { from: ["For checking"], to: "Returned", roles: ["menro"] },
  { from: ["For checking"], to: "For archiving", roles: ["menro"] },
  { from: ["For archiving"], to: "Archived", roles: ["approval"] }
];

export const isAssignee = (t, user) => ASSIGNEES.includes(user.name) && t.assignedTo === user.name;

// Can this person make this move from the stage the task is in now?
export const canMove = (t, to, user) => FLOW.some(f =>
  f.to === to && f.from.includes(t.stage) && (f.assignee ? isAssignee(t, user) : f.roles.includes(user.role)));

// Is the task waiting for this person? (the tracker page and the alerts both use this)
export function waitingOn(t, user) {
  if (user.role === "menro") return t.stage === "For checking" || (t.stage === "With assignee" && isAssignee(t, user));
  if (user.role === "approval") {
    if (t.stage === "With assignee" && isAssignee(t, user)) return true;
    return ["Monitoring", "Returned", "For archiving"].includes(t.stage);
  }
  return t.stage === "With assignee" && isAssignee(t, user);
}

// who has it right now, for the card text
export const holder = t =>
  t.stage === "For checking" ? "Sir JC"
  : t.stage === "With assignee" ? (t.assignedTo || "the assigned person")
  : "Approval";

// ---- reading ----
// Sir JC and Jean see every task. Everyone else only gets the tasks given to them.
// (The Firestore rules check the same thing. A query has to ask only for what the rules allow.)
export function watchTasks(user, ok, fail) {
  const all = collection(db, COL);
  const q = user.role === "menro" || user.role === "approval" ? all : query(all, where("assignedTo", "==", user.name));
  return onSnapshot(q, s => {
    const list = s.docs.map(d => ({ ...d.data(), id: d.id })).filter(task => !task.deleted);
    list.sort((a, b) => str(b.updatedAt).localeCompare(str(a.updatedAt)));
    ok(list);
  }, fail || console.error);
}

// ---- writing ----
// Sir JC makes a task. It goes straight to Jean (stage Monitoring). Returns the new id.
// docType is optional: the document the task needs ("inspection", "outgoing", "report").
export async function createTask({ title, assignedTo, docType = "" }, user) {
  if (user.role !== "menro") throw new Error("not-allowed-now");
  const name = str(title).trim().slice(0, 120);
  if (!name) throw new Error("no-title");
  if (!ASSIGNEES.includes(assignedTo)) throw new Error("no-assignee");
  const now = new Date().toISOString(), id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  await setDoc(doc(db, COL, id), {
    title: name, assignedTo, docType: DOC_TYPES[docType] ? docType : "",
    stage: "Monitoring", stageNote: "",
    stageHistory: [{ from: "", to: "Monitoring", by: user.name, at: now, note: "" }],
    comments: [],
    createdBy: user.name, createdAt: now, updatedBy: user.name, updatedAt: now
  });
  return id;
}

// Moves a task to its next stage. It re-reads the task first, so an old screen cannot move it twice.
// Throws Error("not-allowed-now") when that move is not allowed from the stage the task is really in,
// and Error("need-note") when Sir JC returns a task without writing why.
export async function moveTask(t, to, user, note = "") {
  const ref = doc(db, COL, t.id), snap = await getDoc(ref);
  if (!snap.exists()) throw new Error("This task no longer exists.");
  const cur = { ...snap.data(), id: t.id }, from = cur.stage;
  if (!canMove(cur, to, user)) throw new Error("not-allowed-now");
  const text = str(note).trim().slice(0, 500);
  if (to === "Returned" && !text) throw new Error("need-note");
  const now = new Date().toISOString();
  // Sir JC's note has to reach the assigned person, so it stays when Jean sends a Returned task back to them.
  const keepNote = from === "Returned" && to === "With assignee";
  await updateDoc(ref, {
    stage: to,
    stageNote: to === "Returned" ? text : keepNote ? str(cur.stageNote) : "",
    stageHistory: [...(Array.isArray(cur.stageHistory) ? cur.stageHistory : []), { from, to, by: user.name, at: now, note: text }],
    updatedBy: user.name, updatedAt: now
  });
}

// Adds one comment. Sir JC, Jean and the assigned person can comment until the task is Archived.
// arrayUnion adds to the list without rewriting it, so two people commenting at once do not erase each other.
export async function addComment(t, text, user) {
  const ref = doc(db, COL, t.id), snap = await getDoc(ref);
  if (!snap.exists()) throw new Error("This task no longer exists.");
  const cur = { ...snap.data(), id: t.id };
  const may = user.role === "menro" || user.role === "approval" || isAssignee(cur, user);
  if (!may || cur.stage === "Archived") throw new Error("not-allowed-now");
  const clean = str(text).trim().slice(0, 500);
  if (!clean) throw new Error("no-text");
  await updateDoc(ref, { comments: arrayUnion({ by: user.name, at: new Date().toISOString(), text: clean }) });
}

// Moves a task to Trash. Only Sir JC may delete tasks.
export async function deleteTask(t, user) {
  if (user.role !== "menro") throw new Error("not-allowed-now");
  const ref = doc(db, COL, t.id), snap = await getDoc(ref);
  if (!snap.exists()) throw new Error("This task no longer exists.");
  await softDelete("task", t.id, user);
}