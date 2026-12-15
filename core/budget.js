// core/budget.js - yearly budget lines. Each line has a budget amount and a "breakdown" list (name + amount).
// "used" is the total of the breakdown. Sir JC can change everything on a line. Zeus can only add/remove breakdown entries.
// (The older expense-log functions at the bottom are kept but the Budget page no longer shows them.)
import { db, auth } from "./firebase.js";
import {
  collection, onSnapshot, doc, runTransaction, updateDoc, addDoc, deleteDoc,
  getDocs, query, where, writeBatch
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { parseAmount } from "./payroll.js";

export const BUDGET_FUNDS = [
  { id: "general", label: "General fund" },
  { id: "df", label: "20% Development Fund" },
  { id: "trust", label: "CALAMITY FUND (5%)" }
];

// Standard starting lines used when setting up a new budget year.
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
export const entriesOf = line => (Array.isArray(line.breakdown) ? line.breakdown : []);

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
  const data = {
    year, fund, name: clean, code: text(code, "account code", 60, false), amount: parseAmount(amount), used: parseUsed(used), breakdown: [],
    createdBy: user.name, createdAt: now, updatedBy: user.name, updatedAt: now
  };
  await runTransaction(db, async transaction => {
    if ((await transaction.get(ref)).exists()) throw new Error("This budget line already exists for that year.");
    transaction.set(ref, data);
  });
}

// Sir JC: change the name, code and budget. (Used is changed through the breakdown.)
export async function updateLine(line, { name, code, amount }, user) {
  if (!canSetBudget(user)) throw refuse();
  await updateDoc(doc(db, "budgetLines", line.id), {
    name: text(name, "budget line name", 200, true),
    code: text(code, "account code", 60, false),
    amount: parseAmount(amount),
    updatedBy: user.name, updatedAt: new Date().toISOString()
  });
}

export async function deleteLine(line, user) {
  if (!canSetBudget(user)) throw refuse();
  await deleteDoc(doc(db, "budgetLines", line.id));
}

export async function deleteBudgetYear(year, user) {
  if (!canSetBudget(user)) throw refuse();
  if (!Number.isInteger(year)) throw new Error("Choose a valid year.");

  const [lineSnap, expenseSnap, prSnap] = await Promise.all([
    getDocs(query(collection(db, "budgetLines"), where("year", "==", year))),
    getDocs(query(collection(db, "budgetExpenses"), where("year", "==", year))),
    getDocs(collection(db, "purchaseRequests"))
  ]);

  const refs = [
    ...lineSnap.docs.map(item => item.ref),
    ...expenseSnap.docs.map(item => item.ref)
  ];
  for (let i = 0; i < refs.length; i += 400) {
    const batch = writeBatch(db);
    refs.slice(i, i + 400).forEach(ref => batch.delete(ref));
    await batch.commit();
  }

  const chargedPRs = prSnap.docs.filter(item => item.data().charge?.year === year);
  for (let i = 0; i < chargedPRs.length; i += 400) {
    const batch = writeBatch(db);
    chargedPRs.slice(i, i + 400).forEach(item => {
      const data = item.data(), now = new Date().toISOString();
      batch.update(item.ref, {
        charge: null,
        updatedBy: user.name,
        updatedAt: now,
        history: [...(Array.isArray(data.history) ? data.history : []), {
          at: now, by: user.name, type: "Charge removed", from: "", to: "",
          note: "Removed after deleting the " + year + " budget"
        }]
      });
    });
    await batch.commit();
  }
  return refs.length + chargedPRs.length;
}

// ---- breakdown: add or remove one named entry; "used" always follows ----

export async function addUsedEntry(line, { name, amount }, user) {
  if (!canSetUsed(user)) throw refuse();
  const label = text(name, "name", 120, true);
  const n = parseAmount(amount);
  if (!(n > 0)) throw new Error("Enter an amount greater than zero.");
  const ref = doc(db, "budgetLines", line.id);
  await runTransaction(db, async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error("This budget line no longer exists.");
    const cur = snap.data(), list = entriesOf(cur);
    const t = new Date().toISOString();
    tx.update(ref, {
      breakdown: [...list, { id: newId(), name: label, amount: n, at: t, by: user.name }],
      used: round2(usedOf(cur) + n),
      updatedBy: user.name, updatedAt: t
    });
  });
}

export async function removeUsedEntry(line, entryId, user) {
  if (!canSetUsed(user)) throw refuse();
  const ref = doc(db, "budgetLines", line.id);
  await runTransaction(db, async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error("This budget line no longer exists.");
    const cur = snap.data(), list = entriesOf(cur), e = list.find(x => x.id === entryId);
        if (e.prId) throw new Error("This entry comes from a PR. Remove the charge in the PR page.");
    tx.update(ref, {
      breakdown: list.filter(x => x.id !== entryId),
      used: Math.max(0, round2(usedOf(cur) - (Number(e.amount) || 0))),
      updatedBy: user.name, updatedAt: new Date().toISOString()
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