// core/pr.js - Purchase Requests (PR) and Reimbursements: the list of offices, the records, up to 5 photos each,
// the amount, and the budget line the PR is charged to.
// A reimbursement works exactly like a PR. The only difference is the `type` field on the record.
import { db } from "./firebase.js";
import { collection, onSnapshot, doc, getDoc, setDoc, updateDoc, deleteDoc, runTransaction } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { parseAmount } from "./payroll.js";
import { entriesOf, voidPatch, addHistory } from "./budget.js";
import { softDelete } from "./trash.js";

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
const round2 = n => Math.round(n * 100) / 100;
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const usedOf = l => Number(l.used) || 0;
export const canUpdatePR = u => u.role === "menro" || u.role === "pr";

// the amount is optional: blank means "not set yet" (null). Older records have no amount at all.
const cleanAmount = v => (v === "" || v === null || v === undefined) ? null : parseAmount(v);
export const peso = n => new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" }).format(n);
export const moneyOf = p => (p && p.amount !== null && p.amount !== undefined && p.amount !== "") ? peso(Number(p.amount)) : "—";

export function watchPRs(ok, fail) {
  return onSnapshot(collection(db, "purchaseRequests"), s => {
    const l = s.docs.map(d => ({ ...d.data(), id: d.id })).filter(x => !x.deleted);      // trashed ones are hidden everywhere (the TV too)    l.sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")));
    ok(l);
  }, fail || console.error);
}
// prNo is the AIP Code (the field keeps its old name so older records still work).
export async function createPR({ title, prNo, type, amount }, user) {
  if (user.role !== "menro") throw refuse();
  const now = new Date().toISOString(), id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  await setDoc(doc(db, "purchaseRequests", id), { title, prNo: prNo || "", type: TYPES.includes(type) ? type : "PR", amount: cleanAmount(amount), charge: null, office: START, createdBy: user.name, createdAt: now, updatedBy: user.name, updatedAt: now,
    history: [{ at: now, by: user.name, type: "Created", from: "", to: START, note: "" }] });
  return id;
}

// Sir JC only: set or change the amount. If the PR is charged to a budget line, that line's entry, Used and history follow.
export async function updateAmount(pr, amount, user) {
  if (user.role !== "menro") throw refuse();
  const next = cleanAmount(amount);
  const prRef = doc(db, "purchaseRequests", pr.id);
  await runTransaction(db, async tx => {
    const prSnap = await tx.get(prRef);
    if (!prSnap.exists()) throw new Error("This request no longer exists.");
    const cur = prSnap.data(), before = cur.amount ?? null, ch = cur.charge || null;
    if (next === before) throw new Error("The amount is the same.");
    if (ch && !(next > 0)) throw new Error("Remove the budget charge first, then clear the amount.");
    const lineSnap = ch ? await tx.get(doc(db, "budgetLines", ch.lineId)) : null;
    const t = new Date().toISOString();
    if (lineSnap && lineSnap.exists()) {
      const ld = lineSnap.data(), list = entriesOf(ld), e = list.find(x => x.id === ch.entryId && !x.voided);
      if (e) tx.update(lineSnap.ref, {
        breakdown: list.map(x => x.id === e.id ? { ...x, amount: next } : x),
        used: Math.max(0, round2(usedOf(ld) - (Number(e.amount) || 0) + next)),
        history: addHistory(ld, user, "PR amount changed", e.name + ": " + peso(Number(e.amount) || 0) + " \u2192 " + peso(next), t),
        updatedBy: user.name, updatedAt: t
      });
    }
    tx.update(prRef, {
      amount: next, updatedBy: user.name, updatedAt: t,
      history: [...hist(cur), { at: t, by: user.name, type: "Amount", from: "", to: "", note: "Amount: " + moneyOf(cur) + " \u2192 " + (next === null ? "—" : peso(next)) }]
    });
  });
}

// Sir JC only: charge the PR to a budget line. It adds an entry to that line's breakdown (so Used goes up).
// If it was charged to another line before, the old entry is voided there (not erased).
export async function chargePR(pr, line, user) {
  if (user.role !== "menro") throw refuse();
  const prRef = doc(db, "purchaseRequests", pr.id), newRef = doc(db, "budgetLines", line.id);
  await runTransaction(db, async tx => {
    const prSnap = await tx.get(prRef);
    if (!prSnap.exists()) throw new Error("This request no longer exists.");
    const cur = prSnap.data(), amt = Number(cur.amount), old = cur.charge || null;
    if (!(amt > 0)) throw new Error("Set the amount first.");
    if (old && old.lineId === line.id) throw new Error("It is already charged to this budget line.");
    const newSnap = await tx.get(newRef);
    if (!newSnap.exists()) throw new Error("This budget line no longer exists.");
    const oldSnap = old ? await tx.get(doc(db, "budgetLines", old.lineId)) : null;
    const t = new Date().toISOString(), nl = newSnap.data(), entryId = newId();
    if (oldSnap && oldSnap.exists()) {
      const out = voidPatch(oldSnap.data(), old.entryId, "Charge moved to " + nl.name, user, t);
      if (out) tx.update(oldSnap.ref, { ...out, updatedBy: user.name, updatedAt: t });
    }
    const fundLabel = ({ general: "General fund", df: "20% Development Fund", trust: "TRUST FUND (5%)" })[nl.fund] || nl.fund;
    const entry = { id: entryId, name: (typeOf(cur) + ": " + String(cur.title || "")).slice(0, 120), amount: amt, at: t, by: user.name, prId: pr.id };
    tx.update(newRef, {
      breakdown: [...entriesOf(nl), entry],
      used: round2(usedOf(nl) + amt),
      history: addHistory(nl, user, "PR charged", entry.name + " (" + peso(amt) + ")", t),
      updatedBy: user.name, updatedAt: t
    });
    tx.update(prRef, {
      charge: { lineId: line.id, lineName: nl.name, fundLabel, year: nl.year, entryId },
      updatedBy: user.name, updatedAt: t,
      history: [...hist(cur), { at: t, by: user.name, type: "Charged", from: "", to: "", note: "Charged to " + nl.name + " (" + peso(amt) + ")" }]
    });
  });
}

// Sir JC only: take the charge off. The entry is voided on the budget line (Used goes back down) and stays in its history.
export async function unchargePR(pr, user) {
  if (user.role !== "menro") throw refuse();
  const prRef = doc(db, "purchaseRequests", pr.id);
  await runTransaction(db, async tx => {
    const prSnap = await tx.get(prRef);
    if (!prSnap.exists()) throw new Error("This request no longer exists.");
    const cur = prSnap.data(), ch = cur.charge || null;
    if (!ch) return;
    const lineSnap = await tx.get(doc(db, "budgetLines", ch.lineId));
    const t = new Date().toISOString();
    if (lineSnap.exists()) {
      const out = voidPatch(lineSnap.data(), ch.entryId, "Charge removed from the PR", user, t);
      if (out) tx.update(lineSnap.ref, { ...out, updatedBy: user.name, updatedAt: t });
    }
    tx.update(prRef, {
      charge: null, updatedBy: user.name, updatedAt: t,
      history: [...hist(cur), { at: t, by: user.name, type: "Charge removed", from: "", to: "", note: "Removed from " + ch.lineName }]
    });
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
  if (pr.charge) await unchargePR(pr, user);          // the charge comes off the budget line (it stays in that line's history)
  await softDelete("pr", pr.id, user);                // then the PR goes to the trash, with its pages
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