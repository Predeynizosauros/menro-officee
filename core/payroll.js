// core/payroll.js - payroll batches, their movement between offices, and one yearly office budget.
import { db } from "./firebase.js";
import { collection, onSnapshot, doc, runTransaction, setDoc, deleteDoc } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { softDelete } from "./trash.js";

export const PAYROLL_GROUPS = ["Landfill 1", "Landfill 2", "Streetsweeper", "Office", "Enforcer"];
export const PAYROLL_CUTOFFS = [
  { id: "first", label: "1-15" },
  { id: "second", label: "16-30/31" },
  { id: "full", label: "1-30/31" }
];
// The offices a batch moves through, in order. "Done" is the last step and is set with the Done button.
export const PAYROLL_LOCATIONS = ["MENRO", "HR", "Mayor's Office", "Budget Office", "Accounting Office"];
export const DONE = "Done";
export const PAYROLL_LINE = "Other General Services";
export const payrollLineId = year => year + "_general_other-general-services";
const ALL_LOCATIONS = [...PAYROLL_LOCATIONS, DONE];

const refuse = () => Object.assign(new Error("Your account is not allowed to do that."), { code: "permission-denied" });
const canManagePayroll = user => user.role === "payroll";
const validMonth = month => /^\d{4}-(0[1-9]|1[0-2])$/.test(month);
const slug = group => group.toLowerCase().replace(/[^a-z0-9]+/g, "-");
const batchId = ({ group, month, cutoff }) => slug(group) + "_" + month + "_" + cutoff;
const budgetId = year => "office_" + year;
const round2 = n => Math.round(n * 100) / 100;
const arr = value => Array.isArray(value) ? value : [];
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const peso = n => new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" }).format(Number(n) || 0);
const monthName = month => {
  const [year, number] = String(month).split("-").map(Number);
  return new Intl.DateTimeFormat("en-PH", { month: "long", year: "numeric", timeZone: "UTC" })
    .format(new Date(Date.UTC(year, number - 1, 1)));
};
const entryName = batch => ("Payroll: " + batch.group + " · " + monthName(batch.month) + " · " +
  (PAYROLL_CUTOFFS.find(item => item.id === batch.cutoff)?.label || batch.cutoff)).slice(0, 120);
const histAdd = (line, user, type, note, at) =>
  [...arr(line.history), { at, by: user.name, type, note: String(note || "").slice(0, 300) }].slice(-200);
const missingPayrollLine = year => new Error('The "' + PAYROLL_LINE + '" budget line for ' + year +
  " is not set up yet. Ask Sir JC to add it in Budget monitoring (General fund).");
const payrollTrashReason = "Payroll moved to Trash";

function charge(line, batch, payId, amount, user, at) {
  const entry = { id: newId(), name: entryName(batch), amount, at, by: user.name, payId };
  return {
    breakdown: [...arr(line.breakdown), entry],
    used: round2((Number(line.used) || 0) + amount),
    history: histAdd(line, user, "Payroll charged", entry.name + " (" + peso(amount) + ")", at),
    updatedBy: user.name, updatedAt: at
  };
}

// turns what Alan typed into a clean number (peso, 2 decimals) or throws a readable error
export function parseAmount(value) {
  const n = Number(value);
  if (value === "" || value === null || !Number.isFinite(n) || n < 0 || n > 100000000) throw new Error("Enter a valid amount.");
  return round2(n);
}

// office budget, total used and remaining for one year, plus how much each group used
// (amounts = the payrollAmounts documents, one per batch)
export function budgetSummary(year, budgets, amounts) {
  const found = budgets.find(b => b.year === year && !b.group);   // ignores old per-group budgets
  const budget = found ? Number(found.amount) : null;
  const inYear = amounts.filter(p => String(p.month).startsWith(year + "-"));
  const sum = list => round2(list.reduce((total, p) => total + (Number(p.amount) || 0), 0));
  const used = sum(inYear);
  return {
    budget, used,
    remaining: budget === null ? null : round2(budget - used),
    byGroup: PAYROLL_GROUPS.map(group => ({ group, used: sum(inYear.filter(p => p.group === group)) }))
  };
}

export function payrollSummary(year, line, amounts) {
  const inYear = amounts.filter(item => String(item.month).startsWith(year + "-"));
  const sum = list => round2(list.reduce((total, item) => total + (Number(item.amount) || 0), 0));
  const budget = line ? Number(line.amount) : null;
  const used = line ? Number(line.used) || 0 : null;
  return {
    budget, used,
    remaining: budget === null || used === null ? null : round2(budget - used),
    byGroup: PAYROLL_GROUPS.map(group => ({ group, used: sum(inYear.filter(item => item.group === group)) }))
  };
}

export function watchPayrolls(ok, fail) {
  return onSnapshot(collection(db, "payrollTracking"), snapshot => {
    const batches = snapshot.docs.map(item => ({ ...item.data(), id: item.id })).filter(item => !item.deleted);
    batches.sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")));
    ok(batches);
  }, fail || console.error);
}

export function watchAmounts(ok, fail) {
  return onSnapshot(collection(db, "payrollAmounts"), snapshot => {
    ok(snapshot.docs.map(item => ({ ...item.data(), id: item.id })).filter(item => !item.deleted));
  }, fail || console.error);
}

export function watchBudgets(ok, fail) {
  return onSnapshot(collection(db, "payrollBudgets"), snapshot => {
    ok(snapshot.docs.map(item => ({ ...item.data(), id: item.id })));
  }, fail || console.error);
}

export function watchPayrollLines(ok, fail) {
  const year = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Manila", year: "numeric" }).format(new Date()));
  const lines = new Map();
  const stop = [year - 1, year, year + 1].map(y => {
    const ref = doc(db, "budgetLines", payrollLineId(y));
    return onSnapshot(ref, snapshot => {
      if (snapshot.exists()) lines.set(snapshot.id, { ...snapshot.data(), id: snapshot.id });
      else lines.delete(ref.id);
      ok([...lines.values()]);
    }, fail || console.error);
  });
  return () => stop.forEach(unsubscribe => unsubscribe());
}

export async function setBudget({ year, amount }, user) {
  if (!canManagePayroll(user)) throw refuse();
  if (!Number.isInteger(year) || year < 2020 || year > 2100) throw new Error("Choose a valid year.");
  await setDoc(doc(db, "payrollBudgets", budgetId(year)), {
    year, amount: parseAmount(amount),
    updatedBy: user.name, updatedAt: new Date().toISOString()
  });
}

export async function setPayrollBudget({ year, amount }, user) {
  if (!canManagePayroll(user)) throw refuse();
  if (!Number.isInteger(year) || year < 2020 || year > 2100) throw new Error("Choose a valid year.");
  const next = parseAmount(amount);
  const ref = doc(db, "budgetLines", payrollLineId(year));
  await runTransaction(db, async transaction => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists()) throw missingPayrollLine(year);
    const line = snapshot.data();
    const current = Number(line.amount) || 0;
    if (next === current) return;
    const at = new Date().toISOString();
    transaction.update(ref, {
      amount: next,
      history: histAdd(line, user, "Edited", "Budget: " + peso(current) + " → " + peso(next), at),
      updatedBy: user.name, updatedAt: at
    });
  });
}

export async function deletePayrollBudget(year, user) {
  if (!canManagePayroll(user)) throw refuse();
  if (!Number.isInteger(year)) throw new Error("Choose a valid year.");
  await deleteDoc(doc(db, "payrollBudgets", budgetId(year)));
  return 1;
}

export async function deletePayroll(batch, user) {
  await softDelete("payroll", batch.id, user);
}

export async function createPayroll({ group, month, cutoff, amount }, user) {
  if (!canManagePayroll(user)) throw refuse();
  if (!PAYROLL_GROUPS.includes(group)) throw new Error("Choose a valid payroll group.");
  if (!validMonth(month)) throw new Error("Choose a valid payroll month.");
  if (!PAYROLL_CUTOFFS.some(item => item.id === cutoff)) throw new Error("Choose a valid payroll cutoff.");
  const total = parseAmount(amount);

  const now = new Date().toISOString();
  const id = batchId({ group, month, cutoff });
  const ref = doc(db, "payrollTracking", id);
  const lineRef = doc(db, "budgetLines", payrollLineId(Number(month.slice(0, 4))));
  const data = {
    group, month, cutoff, location: PAYROLL_LOCATIONS[0],
    createdBy: user.name, createdAt: now, updatedBy: user.name, updatedAt: now,
    history: [{ at: now, by: user.name, from: "", to: PAYROLL_LOCATIONS[0] }]
  };
  await runTransaction(db, async transaction => {
    const existing = await transaction.get(ref);
    if (existing.exists()) throw new Error("This payroll batch already exists.");
    const line = await transaction.get(lineRef);
    if (!line.exists()) throw missingPayrollLine(Number(month.slice(0, 4)));
    transaction.set(ref, data);
    transaction.set(doc(db, "payrollAmounts", id), { group, month, cutoff, amount: total, updatedBy: user.name, updatedAt: now });
    transaction.update(lineRef, charge(line.data(), { group, month, cutoff }, id, total, user, now));
  });
  return { id, ...data };
}

export async function updatePayrollAmount(batch, amount, user) {
  if (!canManagePayroll(user)) throw refuse();
  const next = parseAmount(amount);
  const trackingRef = doc(db, "payrollTracking", batch.id);
  const amountRef = doc(db, "payrollAmounts", batch.id);
  await runTransaction(db, async transaction => {
    const tracking = await transaction.get(trackingRef);
    if (!tracking.exists()) throw new Error("This payroll batch no longer exists.");
    const current = tracking.data();
    if (current.location === DONE) throw new Error("This payroll is done. Reopen it to change the amount.");
    if (current.deleted) throw new Error("This payroll is in Trash. Restore it before changing the amount.");
    if (!validMonth(current.month)) throw new Error("This payroll batch has an invalid month.");
    const year = Number(current.month.slice(0, 4));
    const savedAmount = await transaction.get(amountRef);
    const lineRef = doc(db, "budgetLines", payrollLineId(year));
    const line = await transaction.get(lineRef);
    if (savedAmount.exists() && Number(savedAmount.data().amount) === next) return;
    if (!line.exists()) throw missingPayrollLine(year);

    const at = new Date().toISOString();
    const lineData = line.data(), entries = arr(lineData.breakdown);
    const entry = entries.find(item => item.payId === batch.id && !item.voided);
    let update;
    if (entry) {
      const oldAmount = Number(entry.amount) || 0;
      update = {
        breakdown: entries.map(item => item.id === entry.id
          ? { ...item, amount: next, editedBy: user.name, editedAt: at }
          : item),
        used: Math.max(0, round2((Number(lineData.used) || 0) - oldAmount + next)),
        history: histAdd(lineData, user, "Payroll amount changed",
          entry.name + ": " + peso(oldAmount) + " → " + peso(next), at),
        updatedBy: user.name, updatedAt: at
      };
    } else {
      update = charge(lineData, current, batch.id, next, user, at);
    }
    transaction.update(lineRef, update);
    transaction.set(amountRef, {
      group: current.group, month: current.month, cutoff: current.cutoff,
      amount: next, updatedBy: user.name, updatedAt: at
    });
  });
}

export async function repairDeletedPayrollCharges(line, user) {
  if (!canManagePayroll(user)) throw refuse();
  if (!line || line.id !== payrollLineId(Number(line.year))) throw new Error("Choose the payroll budget line.");
  const ids = [...new Set(arr(line.breakdown)
    .filter(entry => entry.payId && !entry.voided)
    .map(entry => entry.payId))];
  let repaired = 0;
  for (const id of ids) {
    const trackingRef = doc(db, "payrollTracking", id);
    const amountRef = doc(db, "payrollAmounts", id);
    const lineRef = doc(db, "budgetLines", line.id);
    const changed = await runTransaction(db, async transaction => {
      const tracking = await transaction.get(trackingRef);
      const amount = await transaction.get(amountRef);
      const currentLine = await transaction.get(lineRef);
      if (!currentLine.exists()) throw new Error("This payroll budget line no longer exists.");
      const deletedToTrash = tracking.exists() && tracking.data().deleted === true;
      const erased = !tracking.exists() && (!amount.exists() || amount.data().deleted === true);
      if (!deletedToTrash && !erased) return false;

      const current = currentLine.data(), entries = arr(current.breakdown);
      const active = entries.filter(item => item.payId === id && !item.voided);
      if (!active.length) return false;
      const total = active.reduce((sum, entry) => sum + (Number(entry.amount) || 0), 0);
      const at = new Date().toISOString();
      const reason = deletedToTrash ? payrollTrashReason : "Payroll batch permanently erased";
      transaction.update(lineRef, {
        breakdown: entries.map(item => item.payId === id && !item.voided
          ? { ...item, voided: true, voidReason: reason, voidedBy: user.name, voidedAt: at }
          : item),
        used: Math.max(0, round2((Number(current.used) || 0) - total)),
        history: histAdd(current, user, deletedToTrash ? "Payroll moved to Trash" : "Payroll charge reconciled", id, at),
        updatedBy: user.name, updatedAt: at
      });
      return true;
    });
    if (changed) repaired += 1;
  }
  return repaired;
}

// Reads the latest copy, checks it, and moves the batch in the same step (one history entry per move).
async function move(batch, user, pick) {
  if (!canManagePayroll(user)) throw refuse();
  const ref = doc(db, "payrollTracking", batch.id);
  await runTransaction(db, async transaction => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists()) throw new Error("This payroll batch no longer exists.");
    const current = snapshot.data();
    if (!ALL_LOCATIONS.includes(current.location)) throw new Error("This payroll batch has an invalid location.");
    const history = Array.isArray(current.history) ? current.history : [];
    const to = pick(current, history);
    if (current.location === to) throw new Error("Choose a different location.");
    const now = new Date().toISOString();
    transaction.update(ref, {
      location: to, updatedBy: user.name, updatedAt: now,
      history: [...history, { at: now, by: user.name, from: current.location, to }]
    });
  });
}

// move to another office
export const updatePayroll = (batch, to, user) => move(batch, user, current => {
  if (!PAYROLL_LOCATIONS.includes(to)) throw new Error("Choose a valid payroll location.");
  if (current.location === DONE) throw new Error("This payroll is done. Reopen it first.");
  return to;
});

// the Done button
export const markDone = (batch, user) => move(batch, user, current => {
  if (current.location === DONE) throw new Error("This payroll is already done.");
  return DONE;
});

// undo Done: goes back to the office it was in before
export const reopenPayroll = (batch, user) => move(batch, user, (current, history) => {
  if (current.location !== DONE) throw new Error("This payroll is not done.");
  const last = [...history].reverse().find(h => h.to === DONE);
  return last && PAYROLL_LOCATIONS.includes(last.from) ? last.from : PAYROLL_LOCATIONS[PAYROLL_LOCATIONS.length - 1];
});