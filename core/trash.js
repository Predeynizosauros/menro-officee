// core/trash.js - deletion hides an item and marks it for 30 days. Its manager can restore it or erase it.
// After 30 days it is erased automatically (Firestore TTL on the "deleteAt" field, see the setup steps) and, as a backup,
// whenever the Trash page is opened.
import { db } from "./firebase.js";
import { collection, doc, getDoc, getDocs, query, where, deleteDoc, deleteField, Timestamp, writeBatch, runTransaction } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

export const TRASH_DAYS = 30;
const DAY = 864e5;
const refuse = () => Object.assign(new Error("Your account is not allowed to do that."), { code: "permission-denied" });

// What can go to the trash. To add another kind of item, add one line here.
//   coll = its collection, name = how it is shown in the Trash, extra = related documents to hide and erase with it
export const KINDS = {
  pr: {
    label: "PR / reimbursement", coll: "purchaseRequests", role: "menro",
    name: x => (x.type === "Reimbursement" ? "Reimbursement: " : "PR: ") + (x.title || "(no title)"),
    extra: { coll: "prPhotos", field: "prId" }
  },
  payroll: {
    label: "Payroll batch", coll: "payrollTracking", role: "payroll",
    name: x => [x.group || "Payroll", x.month || "", x.cutoff || ""].filter(Boolean).join(" - "),
    extra: { coll: "payrollAmounts", id: id => id, hide: true }
  },
  task: {
    label: "Task", coll: "taskFlow", role: "menro",
    name: x => x.title || "(no name)"
  }
};

const kindOf = kind => {
  const found = KINDS[kind];
  if (!found) throw new Error("Unknown trash item.");
  return found;
};

const extraDocs = async (k, id) => {
  if (!k.extra) return [];
  if (k.extra.id) {
    const snapshot = await getDoc(doc(db, k.extra.coll, k.extra.id(id)));
    return snapshot.exists() ? [snapshot] : [];
  }
  return (await getDocs(query(collection(db, k.extra.coll), where(k.extra.field, "==", id)))).docs;
};

const PAYROLL_TRASH_REASON = "Payroll moved to Trash";
const payrollLineRef = month => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(month || ""))
  ? doc(db, "budgetLines", String(month).slice(0, 4) + "_general_other-general-services")
  : null;
const lineEntries = line => Array.isArray(line.breakdown) ? line.breakdown : [];
const lineHistory = (line, user, type, note, at) =>
  [...(Array.isArray(line.history) ? line.history : []),
    { at, by: user.name, type, note: String(note || "").slice(0, 300) }].slice(-200);
const round2 = value => Math.round(value * 100) / 100;

async function trashPayroll(id, user) {
  const trackingRef = doc(db, "payrollTracking", id);
  const amountRef = doc(db, "payrollAmounts", id);
  const deleteAt = Timestamp.fromDate(new Date(Date.now() + TRASH_DAYS * DAY));
  await runTransaction(db, async transaction => {
    const tracking = await transaction.get(trackingRef);
    if (!tracking.exists()) throw new Error("This item no longer exists.");
    const current = tracking.data();
    if (current.deleted) throw new Error("This item is already in Trash.");
    const amount = await transaction.get(amountRef);
    const lineRef = payrollLineRef(current.month);
    const line = lineRef ? await transaction.get(lineRef) : null;
    const at = new Date().toISOString();

    transaction.update(trackingRef, { deleted: true, deletedBy: user.name, deletedAt: at, deleteAt });
    if (amount.exists() && !amount.data().deleted) {
      transaction.update(amountRef, { deleteAt, deleted: true });
    }
    if (line && line.exists()) {
      const data = line.data(), entries = lineEntries(data);
      const active = entries.filter(entry => entry.payId === id && !entry.voided);
      if (active.length) {
        const total = active.reduce((sum, entry) => sum + (Number(entry.amount) || 0), 0);
        transaction.update(lineRef, {
          breakdown: entries.map(entry => entry.payId === id && !entry.voided
            ? { ...entry, voided: true, voidReason: PAYROLL_TRASH_REASON, voidedBy: user.name, voidedAt: at }
            : entry),
          used: Math.max(0, round2((Number(data.used) || 0) - total)),
          history: lineHistory(data, user, "Payroll moved to Trash", id, at),
          updatedBy: user.name, updatedAt: at
        });
      }
    }
  });
}

async function restorePayroll(id, user) {
  const trackingRef = doc(db, "payrollTracking", id);
  const amountRef = doc(db, "payrollAmounts", id);
  await runTransaction(db, async transaction => {
    const tracking = await transaction.get(trackingRef);
    if (!tracking.exists()) throw new Error("This item no longer exists.");
    const current = tracking.data();
    if (!current.deleted) throw new Error("This item is not in Trash.");
    const amount = await transaction.get(amountRef);
    const lineRef = payrollLineRef(current.month);
    const line = lineRef ? await transaction.get(lineRef) : null;
    const at = new Date().toISOString();

    transaction.update(trackingRef, {
      deleted: deleteField(), deletedBy: deleteField(), deletedAt: deleteField(), deleteAt: deleteField(),
      updatedBy: user.name, updatedAt: at
    });
    if (amount.exists() && amount.data().deleted) {
      transaction.update(amountRef, { deleteAt: deleteField(), deleted: deleteField() });
    }
    if (line && line.exists()) {
      const data = line.data(), entries = lineEntries(data);
      const trashed = entries.filter(entry => entry.payId === id && entry.voided && entry.voidReason === PAYROLL_TRASH_REASON);
      if (trashed.length) {
        const total = trashed.reduce((sum, entry) => sum + (Number(entry.amount) || 0), 0);
        transaction.update(lineRef, {
          breakdown: entries.map(entry => {
            if (entry.payId !== id || !entry.voided || entry.voidReason !== PAYROLL_TRASH_REASON) return entry;
            const { voided, voidReason, voidedBy, voidedAt, ...rest } = entry;
            return rest;
          }),
          used: round2((Number(data.used) || 0) + total),
          history: lineHistory(data, user, "Payroll restored", id, at),
          updatedBy: user.name, updatedAt: at
        });
      }
    }
  });
}

async function erasePayroll(id, user) {
  const trackingRef = doc(db, "payrollTracking", id);
  const amountRef = doc(db, "payrollAmounts", id);
  await runTransaction(db, async transaction => {
    const tracking = await transaction.get(trackingRef);
    if (!tracking.exists()) throw new Error("This item no longer exists.");
    const current = tracking.data();
    if (!current.deleted) throw new Error("Move this payroll batch to Trash before erasing it.");
    const amount = await transaction.get(amountRef);
    if (amount.exists() && !amount.data().deleted) {
      throw new Error("The payroll amount is not in Trash. Restore the batch and move it to Trash again.");
    }
    const lineRef = payrollLineRef(current.month);
    const line = lineRef ? await transaction.get(lineRef) : null;
    const at = new Date().toISOString();

    if (line && line.exists()) {
      const data = line.data(), entries = lineEntries(data);
      const active = entries.filter(entry => entry.payId === id && !entry.voided);
      const trashed = entries.filter(entry => entry.payId === id && entry.voided && entry.voidReason === PAYROLL_TRASH_REASON);
      if (active.length || trashed.length) {
        const total = active.reduce((sum, entry) => sum + (Number(entry.amount) || 0), 0);
        transaction.update(lineRef, {
          breakdown: entries.map(entry => entry.payId === id && !entry.voided
            ? { ...entry, voided: true, voidReason: "Payroll batch permanently erased", voidedBy: user.name, voidedAt: at }
            : entry),
          used: Math.max(0, round2((Number(data.used) || 0) - total)),
          history: lineHistory(data, user, "Payroll erased", id, at),
          updatedBy: user.name, updatedAt: at
        });
      }
    }
    if (amount.exists()) transaction.delete(amountRef);
    transaction.delete(trackingRef);
  });
}

// move an item to the trash
export async function softDelete(kind, id, user) {
  const k = kindOf(kind);
  if (user.role !== k.role) throw refuse();
  if (kind === "payroll") return trashPayroll(id, user);
  const ref = doc(db, k.coll, id), snapshot = await getDoc(ref);
  if (!snapshot.exists()) throw new Error("This item no longer exists.");
  if (snapshot.data().deleted) throw new Error("This item is already in Trash.");
  const at = new Date().toISOString(), until = Timestamp.fromDate(new Date(Date.now() + TRASH_DAYS * DAY));
  const batch = writeBatch(db);
  batch.update(ref, { deleted: true, deletedBy: user.name, deletedAt: at, deleteAt: until });
  for (const d of await extraDocs(k, id)) {
    batch.update(d.ref, { deleteAt: until, ...(k.extra.hide ? { deleted: true } : {}) });
  }
  await batch.commit();
}

// bring an item back
export async function restoreItem(kind, id, user) {
  const k = kindOf(kind);
  if (user.role !== k.role) throw refuse();
  if (kind === "payroll") return restorePayroll(id, user);
  const batch = writeBatch(db);
  batch.update(doc(db, k.coll, id), { deleted: deleteField(), deletedBy: deleteField(), deletedAt: deleteField(), deleteAt: deleteField(), updatedBy: user.name, updatedAt: new Date().toISOString() });
  for (const d of await extraDocs(k, id)) {
    batch.update(d.ref, { deleteAt: deleteField(), ...(k.extra.hide ? { deleted: deleteField() } : {}) });
  }
  await batch.commit();
}

// erase an item for good, including its related documents
export async function eraseItem(kind, id, user) {
  const k = kindOf(kind);
  if (user.role !== k.role) throw refuse();
  if (kind === "payroll") return erasePayroll(id, user);
  for (const d of await extraDocs(k, id)) await deleteDoc(d.ref);
  await deleteDoc(doc(db, k.coll, id));
}

// everything in the trash, newest first. left = days left (0 or less = expired)
export async function listTrash(user) {
  if (!Object.values(KINDS).some(k => k.role === user.role)) throw refuse();
  const out = [];
  for (const [kind, k] of Object.entries(KINDS)) {
    if (k.role !== user.role) continue;
    const snap = await getDocs(query(collection(db, k.coll), where("deleted", "==", true)));
    snap.docs.forEach(d => {
      const x = d.data();
      const end = x.deleteAt && x.deleteAt.toMillis ? x.deleteAt.toMillis() : new Date(x.deletedAt || 0).getTime() + TRASH_DAYS * DAY;
      out.push({ kind, id: d.id, label: k.label, name: k.name(x), by: x.deletedBy || "", at: x.deletedAt || "", left: Math.ceil((end - Date.now()) / DAY) });
    });
  }
  return out.sort((a, b) => String(b.at).localeCompare(String(a.at)));
}