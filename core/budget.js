// core/budget.js - yearly budget lines. Each line has a budget amount, a "breakdown" list (name + amount) and a history.
// "used" is the total of the breakdown entries that are not voided. PR and payroll charges are managed at their source.
import { db, auth } from "./firebase.js";
import {
  collection, onSnapshot, doc, runTransaction, updateDoc, addDoc, deleteDoc,
  getDocs, query, where, writeBatch
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { parseAmount } from "./payroll.js";

export const BUDGET_FUNDS = [
  { id: "general", label: "General fund" },
  { id: "df", label: "20% Development Fund" },
  { id: "trust", label: "TRUST FUND (5%)" }
];

// Starting lines, taken from the BUDGET 2026 and 20% DF sheets of the Excel file.
// "Other General Services" was removed on purpose. The Trust Fund has no starting lines.
export const SEED_LINES = [
  { fund: "general", name: "Travelling Expenses - Local", code: "5-02-01-010", amount: 35000 },
  { fund: "general", name: "Training Expenses", code: "5-02-02-010", amount: 35000 },
  { fund: "general", name: "Office Supplies Expenses", code: "5-02-03-010", amount: 70000 },
  { fund: "general", name: "Other Supplies and Materials Expenses", code: "5-02-03-990", amount: 30000 },
  { fund: "general", name: "Telephone Expenses", code: "5-02-05-020", amount: 36000 },
  { fund: "general", name: "Internet Subscription Expenses", code: "5-02-05-030", amount: 0 },
  { fund: "general", name: "Repair & Maint. - Machinery & Equipment", code: "5-02-13-050", amount: 14000 },
  { fund: "general", name: "OMOE", code: "5-02-99-990", amount: 100000 },
  { fund: "general", name: "OMOE - Protected Area Management Bureau (PAMB)", code: "5-02-99-990", amount: 50000 },
  { fund: "general", name: "OMOE - Operation & Maintenance of Landfill", code: "5-02-99-990", amount: 0 },
  { fund: "general", name: "OMOE - Social Preparation and Operation of New Landfill", code: "5-02-99-990", amount: 0 },
  { fund: "general", name: "OMOE - Solid Waste Management (SWM) / Waste Analysis Characterization Study (WACS)", code: "5-02-99-990", amount: 20000 },
  { fund: "general", name: "OMOE - Technical Operations, Inspections & Monitoring", code: "5-02-99-990", amount: 25000 },
  { fund: "general", name: "OMOE - Celebration of Environment Month", code: "5-02-99-990", amount: 0 },
  { fund: "df", name: "Watershed and Spring Sources Project (OMOE)", code: "8000-009-3-2-004-009", amount: 600000 },
  { fund: "df", name: "Agroforestry and Livelihood Development Project (OMOE)", code: "8000-009-3-2-004-010", amount: 350000 },
  { fund: "df", name: "Integrated Coastal Resources Management and Development Projects (OMOE)", code: "8000-009-3-2-004-011", amount: 500000 },
  { fund: "df", name: "Procurement of Equipment and Machineries for the Operation of Materials Recovery Facilities", code: "8000-009-3-2-004-017-002", amount: 600000 },
  { fund: "df", name: "Procurement of Garbage Truck", code: "8000-009-3-3-00-009-004-050", amount: 5000000 }
];

const refuse = () => Object.assign(new Error("Your account is not allowed to do that."), { code: "permission-denied" });
const round2 = n => Math.round(n * 100) / 100;
const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const lineIdOf = ({ year, fund, name }) => year + "_" + fund + "_" + slug(name);
const validYear = y => Number.isInteger(y) && y >= 2020 && y <= 2100;
const validDate = d => /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(d);
const myEmail = () => auth.currentUser?.email || "";
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
export const peso = n => new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" }).format(Number(n) || 0);

export const canSetBudget = user => user.role === "menro";
export const canSetUsed = user => user.role === "menro" || user.role === "pr";
export const canAddExpense = user => user.role === "menro" || user.role === "pr";
export const canChangeExpense = (user, expense) =>
  user.role === "menro" || (user.role === "pr" && !!expense.createdByEmail && expense.createdByEmail === myEmail());

function text(value, label, max, required) {
  const s = String(value ?? "").trim();
  if (required && !s) throw new Error("Enter the " + label + ".");
  if (s.length > max) throw new Error("The " + label + " is too long.");
  return s;
}

const parseUsed = value => (value === "" || value === null || value === undefined) ? 0 : parseAmount(value);

function cleanExpense(data) {
  const date = String(data.date || "");
  if (!validDate(date)) throw new Error("Choose a valid date.");
  return {
    date,
    code: text(data.code, "code", 60, false),
    particulars: text(data.particulars, "particulars", 200, true),
    item: text(data.item, "item", 200, false),
    amount: parseAmount(data.amount)
  };
}

const usedOf = line => Number(line.used) || 0;
export const entriesOf = line => (Array.isArray(line.breakdown) ? line.breakdown : []);           // every entry, voided ones too
export const activeEntries = line => entriesOf(line).filter(e => !e.voided);
export const historyOf = line => (Array.isArray(line.history) ? line.history : []);
const MAX_HISTORY = 200;                                                                           // the newest 200 changes are kept per line

// the history list with one more entry (also used by core/pr.js)
export const addHistory = (line, user, type, note, t) => [...historyOf(line), { at: t, by: user.name, type, note: String(note || "").slice(0, 300) }].slice(-MAX_HISTORY);

// the changes that void one entry: it stays in the list (marked), Used goes down, and it is written in the history. null if it is not active.
export function voidPatch(line, entryId, reason, user, t) {
  const list = entriesOf(line), e = list.find(x => x.id === entryId && !x.voided);
  if (!e) return null;
  return {
    breakdown: list.map(x => x.id === entryId ? { ...x, voided: true, voidReason: String(reason || "").slice(0, 200), voidedBy: user.name, voidedAt: t } : x),
    used: Math.max(0, round2(usedOf(line) - (Number(e.amount) || 0))),
    history: addHistory(line, user, "Entry voided", e.name + " (" + peso(e.amount) + "): " + reason, t)
  };
}

// budget, used and remaining for one year, split by fund
export function budgetSummary(year, lines) {
  const total = list => round2(list.reduce((t, n) => t + n, 0));
  const funds = BUDGET_FUNDS.map(f => {
    const rows = lines.filter(l => l.year === year && l.fund === f.id)
      .sort((a, b) => String(a.code).localeCompare(String(b.code)) || String(a.name).localeCompare(String(b.name)))
      .map(line => ({ line, used: usedOf(line), remaining: round2((Number(line.amount) || 0) - usedOf(line)) }));
    const budget = total(rows.map(r => Number(r.line.amount) || 0));
    const spent = total(rows.map(r => r.used));
    return { fund: f.id, label: f.label, rows, budget, used: spent, remaining: round2(budget - spent) };
  });
  const budget = total(funds.map(f => f.budget));
  const spent = total(funds.map(f => f.used));
  return { funds, budget, used: spent, remaining: round2(budget - spent) };
}

export function watchBudgetLines(ok, fail) {
  return onSnapshot(collection(db, "budgetLines"), snapshot => {
    ok(snapshot.docs.map(item => ({ ...item.data(), id: item.id })));
  }, fail || console.error);
}

export function watchBudgetExpenses(ok, fail) {
  return onSnapshot(collection(db, "budgetExpenses"), snapshot => {
    ok(snapshot.docs.map(item => ({ ...item.data(), id: item.id })));
  }, fail || console.error);
}

// ---- budget lines (Sir JC only) ----

export async function saveLine({ year, fund, name, code, amount, used }, user) {
  if (!canSetBudget(user)) throw refuse();
  if (!validYear(year)) throw new Error("Choose a valid year.");
  if (!BUDGET_FUNDS.some(f => f.id === fund)) throw new Error("Choose a fund.");
  const clean = text(name, "budget line name", 200, true);
  const now = new Date().toISOString();
  const ref = doc(db, "budgetLines", lineIdOf({ year, fund, name: clean }));
  const total = parseAmount(amount);
  const data = {
    year, fund, name: clean, code: text(code, "account code", 60, false), amount: total, used: parseUsed(used), breakdown: [],
    history: [{ at: now, by: user.name, type: "Created", note: "Budget " + peso(total) }],
    createdBy: user.name, createdAt: now, updatedBy: user.name, updatedAt: now
  };
  await runTransaction(db, async transaction => {
    if ((await transaction.get(ref)).exists()) throw new Error("This budget line already exists for that year.");
    transaction.set(ref, data);
  });
}

// Sir JC: change the name, code and budget. What changed is written in the history. (Used follows the breakdown.)
export async function updateLine(line, { name, code, amount }, user) {
  if (!canSetBudget(user)) throw refuse();
  const next = { name: text(name, "budget line name", 200, true), code: text(code, "account code", 60, false), amount: parseAmount(amount) };
  const ref = doc(db, "budgetLines", line.id);
  await runTransaction(db, async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error("This budget line no longer exists.");
    const cur = snap.data(), diffs = [];
    if (cur.name !== next.name) diffs.push("Name: " + cur.name + " \u2192 " + next.name);
    if ((cur.code || "") !== next.code) diffs.push("Code: " + (cur.code || "(none)") + " \u2192 " + (next.code || "(none)"));
    if (Number(cur.amount) !== next.amount) diffs.push("Budget: " + peso(cur.amount) + " \u2192 " + peso(next.amount));
    if (!diffs.length) return;
    const t = new Date().toISOString();
    tx.update(ref, { ...next, history: addHistory(cur, user, "Edited", diffs.join("; "), t), updatedBy: user.name, updatedAt: t });
  });
}

// A line with money records is never deleted (edit it instead). Only an empty line can go.
export async function deleteLine(line, user) {
  if (!canSetBudget(user)) throw refuse();
  const ref = doc(db, "budgetLines", line.id);
  await runTransaction(db, async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists()) return;
    const cur = snap.data();
    if (usedOf(cur) > 0 || entriesOf(cur).length) throw new Error("This line has money records, so it cannot be deleted. Edit it instead, or void its entries.");
    tx.delete(ref);
  });
}

// ---- breakdown: add, edit or void one named entry; "used" always follows ----

export async function addUsedEntry(line, { name, amount }, user) {
  if (!canSetUsed(user)) throw refuse();
  const label = text(name, "name", 120, true);
  const n = parseAmount(amount);
  if (!(n > 0)) throw new Error("Enter an amount greater than zero.");
  const ref = doc(db, "budgetLines", line.id);
  await runTransaction(db, async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error("This budget line no longer exists.");
    const cur = snap.data(), t = new Date().toISOString();
    tx.update(ref, {
      breakdown: [...entriesOf(cur), { id: newId(), name: label, amount: n, at: t, by: user.name }],
      used: round2(usedOf(cur) + n),
      history: addHistory(cur, user, "Entry added", label + " (" + peso(n) + ")", t),
      updatedBy: user.name, updatedAt: t
    });
  });
}

export async function editUsedEntry(line, entryId, { name, amount }, user) {
  if (!canSetUsed(user)) throw refuse();
  const label = text(name, "name", 120, true);
  const n = parseAmount(amount);
  if (!(n > 0)) throw new Error("Enter an amount greater than zero.");
  const ref = doc(db, "budgetLines", line.id);
  await runTransaction(db, async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error("This budget line no longer exists.");
    const cur = snap.data(), list = entriesOf(cur), e = list.find(x => x.id === entryId);
    if (!e || e.voided) throw new Error("This entry is not active any more.");
    if (e.prId || e.payId) throw new Error("This entry comes from a PR or a payroll batch. Change it there.");
    if (label === e.name && n === Number(e.amount)) return;
    const t = new Date().toISOString();
    tx.update(ref, {
      breakdown: list.map(x => x.id === entryId ? { ...x, name: label, amount: n, editedBy: user.name, editedAt: t } : x),
      used: Math.max(0, round2(usedOf(cur) - (Number(e.amount) || 0) + n)),
      history: addHistory(cur, user, "Entry edited", e.name + " (" + peso(e.amount) + ") \u2192 " + label + " (" + peso(n) + ")", t),
      updatedBy: user.name, updatedAt: t
    });
  });
}

export async function voidUsedEntry(line, entryId, reason, user) {
  if (!canSetUsed(user)) throw refuse();
  const why = text(reason, "reason", 200, true);
  const ref = doc(db, "budgetLines", line.id);
  await runTransaction(db, async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error("This budget line no longer exists.");
    const cur = snap.data(), e = entriesOf(cur).find(x => x.id === entryId);
    if (!e || e.voided) throw new Error("This entry is not active any more.");
    if (e.prId || e.payId) throw new Error("This entry comes from a PR or a payroll batch. Change it there.");
    const t = new Date().toISOString();
    tx.update(ref, { ...voidPatch(cur, entryId, why, user, t), updatedBy: user.name, updatedAt: t });
  });
}

export async function deleteUsedEntry(line, entryId, user) {
  if (!canSetUsed(user)) throw refuse();
  const ref = doc(db, "budgetLines", line.id);
  await runTransaction(db, async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error("This budget line no longer exists.");
    const cur = snap.data(), list = entriesOf(cur), e = list.find(x => x.id === entryId);
    if (!e) throw new Error("This breakdown entry no longer exists.");
    if (e.prId || e.payId) throw new Error("This entry comes from a PR or a payroll batch. Change it there.");
    const t = new Date().toISOString();
    const activeAmount = e.voided ? 0 : (Number(e.amount) || 0);
    tx.update(ref, {
      breakdown: list.filter(x => x.id !== entryId),
      used: Math.max(0, round2(usedOf(cur) - activeAmount)),
      history: addHistory(cur, user, "Entry deleted", e.name + " (" + peso(e.amount) + ")" + (e.voided ? " (previously voided)" : ""), t),
      updatedBy: user.name,
      updatedAt: t
    });
  });
}

// copies the starting lines into one year; lines that already exist are skipped
export async function seedLines(year, user) {
  if (!canSetBudget(user)) throw refuse();
  if (!validYear(year)) throw new Error("Choose a valid year.");
  const existing = await getDocs(query(collection(db, "budgetLines"), where("year", "==", year)));
  const have = new Set(existing.docs.map(d => d.id));
  const now = new Date().toISOString();
  const batch = writeBatch(db);
  let added = 0;
  SEED_LINES.forEach(s => {
    const id = lineIdOf({ year, fund: s.fund, name: s.name });
    if (have.has(id)) return;
    batch.set(doc(db, "budgetLines", id), {
      year, fund: s.fund, name: s.name, code: s.code, amount: s.amount, used: 0, breakdown: [],
      history: [{ at: now, by: user.name, type: "Created", note: "From the starting list. Budget " + peso(s.amount) }],
      createdBy: user.name, createdAt: now, updatedBy: user.name, updatedAt: now
    });
    added++;
  });
  if (added) await batch.commit();
  return { added, skipped: SEED_LINES.length - added };
}

// ---- old expense log (kept in the database, not shown on the page any more) ----

export async function addExpense(data, user, lines) {
  if (!canAddExpense(user)) throw refuse();
  const line = lines.find(l => l.id === data.lineId);
  if (!line) throw new Error("Choose a budget line.");
  const email = myEmail();
  if (!email) throw new Error("Could not tell which account this is. Please log in again.");
  const now = new Date().toISOString();
  await addDoc(collection(db, "budgetExpenses"), {
    lineId: line.id, year: line.year, ...cleanExpense(data),
    createdBy: user.name, createdByEmail: email, createdAt: now, updatedBy: user.name, updatedAt: now
  });
}

export async function updateExpense(expense, data, user, lines) {
  if (!canChangeExpense(user, expense)) throw refuse();
  const line = lines.find(l => l.id === data.lineId);
  if (!line) throw new Error("Choose a budget line.");
  await updateDoc(doc(db, "budgetExpenses", expense.id), {
    lineId: line.id, year: line.year, ...cleanExpense(data),
    updatedBy: user.name, updatedAt: new Date().toISOString()
  });
}

export async function deleteExpense(expense, user) {
  if (!canChangeExpense(user, expense)) throw refuse();
  await deleteDoc(doc(db, "budgetExpenses", expense.id));
}