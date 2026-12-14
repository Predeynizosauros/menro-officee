// core/pr.js - Purchase Requests (PR) and Reimbursements: the list of offices, the records, and up to 5 photos each.
// A reimbursement works exactly like a PR. The only difference is the `type` field on the record.
import { db } from "./firebase.js";
import { collection, onSnapshot, doc, getDoc, setDoc, updateDoc, deleteDoc } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { parseAmount } from "./payroll.js";

// The offices a PR passes through, in order. Edit this one list to rename or reorder them.
export const START = "MENRO", DONE = "Completed";
export const OFFICES = [START, "OMPDC", "Municipal Accountant", "Budget Office", "Treasury Office", "Admin Office", "GSO", "Mayor's Office", DONE];
export const MAX_PR_PHOTOS = 5;
export const prImgCache = new Map();               // prId -> [{n, data}]

// type: "PR" or "Reimbursement". Records saved before reimbursements existed have no type and count as PRs.
export const TYPES = ["PR", "Reimbursement"];
export const typeOf = p => (p && p.type === "Reimbursement" ? "Reimbursement" : "PR");
export const typeWord = t => (t === "Reimbursement" ? "reimbursement" : "PR");     // how it reads inside a sentence

const refuse = () => Object.assign(new Error("Your account is not allowed to do that."), { code: "permission-denied" });
const hist = p => (Array.isArray(p.history) ? p.history : []);
export const canUpdatePR = u => u.role === "menro" || u.role === "pr";

// the amount is optional: blank means "not set yet" (null). Older records have no amount at all.
const cleanAmount = v => (v === "" || v === null || v === undefined) ? null : parseAmount(v);
const peso = n => new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" }).format(n);
export const moneyOf = p => (p && p.amount !== null && p.amount !== undefined && p.amount !== "") ? peso(Number(p.amount)) : "—";

export function watchPRs(ok, fail) {
  return onSnapshot(collection(db, "purchaseRequests"), s => {
    const l = s.docs.map(d => ({ ...d.data(), id: d.id }));
    l.sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")));
    ok(l);
  }, fail || console.error);
}
// prNo is the AIP Code (the field keeps its old name so older records still work).
export async function createPR({ title, prNo, type, amount }, user) {
  if (user.role !== "menro") throw refuse();
  const now = new Date().toISOString(), id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  await setDoc(doc(db, "purchaseRequests", id), { title, prNo: prNo || "", type: TYPES.includes(type) ? type : "PR", amount: cleanAmount(amount), office: START, createdBy: user.name, createdAt: now, updatedBy: user.name, updatedAt: now,
    history: [{ at: now, by: user.name, type: "Created", from: "", to: START, note: "" }] });
  return id;
}
// Sir JC only: set or change the amount. It is written in the history too.
export async function updateAmount(pr, amount, user) {
  if (user.role !== "menro") throw refuse();
  const next = cleanAmount(amount);
  if (next === (pr.amount ?? null)) throw new Error("The amount is the same.");
  const now = new Date().toISOString();
  await updateDoc(doc(db, "purchaseRequests", pr.id), {
    amount: next, updatedBy: user.name, updatedAt: now,
    history: [...hist(pr), { at: now, by: user.name, type: "Amount", from: "", to: "", note: "Amount: " + moneyOf(pr) + " \u2192 " + (next === null ? "—" : peso(next)) }]
  });
}
// Moves the PR to another office, or just adds a note when the office stays the same.
export async function updatePR(pr, to, note, user) {
  if (!canUpdatePR(user)) throw refuse();
  if (!OFFICES.includes(to)) throw new Error("Unknown office.");
  const now = new Date().toISOString(), moved = to !== pr.office;
  await updateDoc(doc(db, "purchaseRequests", pr.id), {
    office: to, updatedBy: user.name, updatedAt: now,
    history: [...hist(pr), { at: now, by: user.name, type: !moved ? "Note" : to === DONE ? "Completed" : "Moved", from: moved ? pr.office : "", to: moved ? to : "", note: note || "" }]
  });
}
export async function deletePR(pr, user) {
  if (user.role !== "menro") throw refuse();
  for (let n = 1; n <= MAX_PR_PHOTOS; n++) await deleteDoc(doc(db, "prPhotos", pr.id + "_" + n));
  await deleteDoc(doc(db, "purchaseRequests", pr.id));
}

// ---- photos (each one shrunk first, see core/images.js) ----
export async function getPrPhotos(prId) {
  const got = await Promise.all(Array.from({ length: MAX_PR_PHOTOS }, (_, i) => i + 1).map(async n => {
    const s = await getDoc(doc(db, "prPhotos", prId + "_" + n));
    return s.exists() ? { n, data: s.data().data } : null;
  }));
  return got.filter(Boolean);
}
export async function addPrPhoto(prId, dataUrl, user) {
  if (!canUpdatePR(user)) throw refuse();
  const list = prImgCache.get(prId) || [];
  const n = [1, 2, 3, 4, 5].find(x => !list.some(p => p.n === x));
  if (!n) throw new Error("Up to " + MAX_PR_PHOTOS + " pages can be added.");
  await setDoc(doc(db, "prPhotos", prId + "_" + n), { prId, n, data: dataUrl, createdBy: user.name, createdAt: new Date().toISOString() });
  prImgCache.set(prId, [...list, { n, data: dataUrl }].sort((a, b) => a.n - b.n));
}
export async function deletePrPhoto(prId, n, user) {
  if (user.role !== "menro") throw refuse();
  await deleteDoc(doc(db, "prPhotos", prId + "_" + n));
  prImgCache.set(prId, (prImgCache.get(prId) || []).filter(p => p.n !== n));
}