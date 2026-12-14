// core/inventory.js - inventory monitoring for Jayson and Sir JC.
//  * "stock" items (seedlings, supplies): a number that goes down by itself every time something is given, used or lost.
//  * "tool" items (pala and other equipment): borrowed and returned, so we always know how many are out and who has them.
//    Each tool also has a place where it is kept (Office, Landfill 1, ...).
//  * vehicles: plate number, driver and status, with a history of every change.
import { db } from "./firebase.js";
import { collection, onSnapshot, doc, setDoc, deleteDoc, runTransaction } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const refuse = () => Object.assign(new Error("Your account is not allowed to do that."), { code: "permission-denied" });
export const canManageInventory = u => u.role === "archiving" || u.role === "menro";
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const now = () => new Date().toISOString();
const text = (v, max) => String(v || "").trim().slice(0, max);
const arr = v => (Array.isArray(v) ? v : []);
const whole = n => { const x = Number(n); if (!Number.isInteger(x) || x <= 0) throw new Error("Enter a whole number greater than zero."); return x; };

// What can happen to a stock item. sign: + adds to the stock, - takes away from it.
export const STOCK_MOVES = [
  { id: "in", label: "Add stock (received)", sign: 1 },
  { id: "given", label: "Given to someone", sign: -1 },
  { id: "used", label: "Used in an activity", sign: -1 },
  { id: "dead", label: "Died / damaged / lost", sign: -1 }
];
export const TRUCK_STATUS = ["Available", "In use", "Under repair"];
// The places a tool can be kept. Edit this one list to add or rename places ("Other" is always there on the form).
export const TOOL_PLACES = ["Office", "Landfill 1", "Landfill 2", "Nursery", "Warehouse"];

// Tools: total owned minus what is out. Stock: the saved count.
export const outOf = item => arr(item.out).reduce((sum, o) => sum + (o.qty || 0), 0);
export const onHand = item => item.kind === "tool" ? (item.total || 0) - outOf(item) : (item.qty || 0);

export function watchInventory(ok, fail) {
  return onSnapshot(collection(db, "inventoryItems"), snap => {
    const list = snap.docs.map(d => ({ ...d.data(), id: d.id }));
    list.sort((a, b) => String(a.name).localeCompare(String(b.name)));
    ok(list);
  }, fail || console.error);
}
export function watchTrucks(ok, fail) {
  return onSnapshot(collection(db, "trucks"), snap => {
    const list = snap.docs.map(d => ({ ...d.data(), id: d.id }));
    list.sort((a, b) => String(a.plate).localeCompare(String(b.plate)));
    ok(list);
  }, fail || console.error);
}

// ---------- items ----------
export async function addItem({ name, kind, unit, amount, place }, user) {
  if (!canManageInventory(user)) throw refuse();
  const title = text(name, 80);
  if (!title) throw new Error("Please type the name of the item.");
  if (!["tool", "stock"].includes(kind)) throw new Error("Unknown kind of item.");
  const start = Number(amount === "" || amount === undefined ? 0 : amount);
  if (!Number.isInteger(start) || start < 0) throw new Error("Enter a whole number (0 or more).");
  const where = kind === "tool" ? text(place, 60) : "";
  if (kind === "tool" && !where) throw new Error("Please type where the tool is kept.");
  const t = now(), id = newId();
  const base = {
    name: title, kind, unit: text(unit, 30) || "pcs",
    createdBy: user.name, createdAt: t, updatedBy: user.name, updatedAt: t,
    log: [{ at: t, by: user.name, type: "Created", code: "created", qty: start, who: "", activity: "", note: where ? "Kept at: " + where : "" }]
  };
  await setDoc(doc(db, "inventoryItems", id), kind === "tool" ? { ...base, total: start, out: [], place: where } : { ...base, qty: start });
  return id;
}

// One safe way to change an item: read the latest copy, change it, write it back in the same step,
// so two people can never make the count wrong at the same time.
async function change(id, fn, user) {
  const ref = doc(db, "inventoryItems", id);
  await runTransaction(db, async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error("This item no longer exists.");
    const next = fn(snap.data());
    tx.update(ref, { ...next, updatedBy: user.name, updatedAt: now() });
  });
}
const entry = (user, e) => ({ at: now(), by: user.name, who: "", activity: "", note: "", ...e });

// Seedlings and supplies: add stock, given out, used in an activity, died / lost.
// (The field is still saved as "activity" so older records keep working, but it is the Location now.)
export async function stockMove(item, code, qty, d, user) {
  if (!canManageInventory(user)) throw refuse();
  const move = STOCK_MOVES.find(m => m.id === code);
  if (!move) throw new Error("Choose what happened.");
  const n = whole(qty), who = text(d.who, 80), activity = text(d.activity, 120), note = text(d.note, 200);
  if ((code === "given" || code === "used") && !who && !activity) throw new Error("Please type the name, or the location.");
  await change(item.id, cur => {
    if (cur.kind !== "stock") throw new Error("This item is not a stock item.");
    const left = (cur.qty || 0) + move.sign * n;
    if (left < 0) throw new Error("Only " + (cur.qty || 0) + " left. You cannot take out " + n + ".");
    return { qty: left, log: [...arr(cur.log), entry(user, { type: move.label, code, qty: n, who, activity, note })] };
  }, user);
}

// Tools: someone borrows some, later returns them (or they get lost or broken).
export async function borrowTool(item, qty, d, user) {
  if (!canManageInventory(user)) throw refuse();
  const n = whole(qty), who = text(d.who, 80), activity = text(d.activity, 120), note = text(d.note, 200);
  if (!who && !activity) throw new Error("Please type who is borrowing it, or the location.");
  await change(item.id, cur => {
    if (cur.kind !== "tool") throw new Error("This item is not a tool.");
    const free = (cur.total || 0) - outOf(cur);
    if (n > free) throw new Error("Only " + free + " available.");
    const t = now();
    return {
      out: [...arr(cur.out), { id: newId(), qty: n, who, activity, note, at: t, by: user.name }],
      log: [...arr(cur.log), entry(user, { type: "Borrowed", code: "borrow", qty: n, who, activity, note })]
    };
  }, user);
}
// lost = true: the tools are gone for good, so the total goes down too.
export async function returnTool(item, outId, qty, lost, user) {
  if (!canManageInventory(user)) throw refuse();
  await change(item.id, cur => {
    const out = arr(cur.out), o = out.find(x => x.id === outId);
    if (!o) throw new Error("This borrow was already closed.");
    const n = whole(qty);
    if (n > o.qty) throw new Error("Only " + o.qty + " were borrowed.");
    const rest = out.map(x => x.id === outId ? { ...x, qty: x.qty - n } : x).filter(x => x.qty > 0);
    const patch = { out: rest, log: [...arr(cur.log), entry(user, { type: lost ? "Lost / broken" : "Returned", code: lost ? "lost" : "return", qty: n, who: o.who || "", activity: o.activity || "" })] };
    if (lost) patch.total = Math.max(0, (cur.total || 0) - n);
    return patch;
  }, user);
}
// Tools: we bought or received more of them.
export async function addUnits(item, qty, note, user) {
  if (!canManageInventory(user)) throw refuse();
  const n = whole(qty);
  await change(item.id, cur => ({ total: (cur.total || 0) + n, log: [...arr(cur.log), entry(user, { type: "Added units", code: "units", qty: n, note: text(note, 200) })] }), user);
}
// Tools: change the place where the tool is kept. It is written in the history.
export async function setPlace(item, place, user) {
  if (!canManageInventory(user)) throw refuse();
  const next = text(place, 60);
  await change(item.id, cur => {
    if (cur.kind !== "tool") throw new Error("This item is not a tool.");
    const before = text(cur.place, 60);
    if (next === before) throw new Error("Nothing was changed.");
    return { place: next, log: [...arr(cur.log), entry(user, { type: "Moved", code: "place", qty: 0, note: "Kept at: " + (before || "(not set)") + " \u2192 " + (next || "(not set)") })] };
  }, user);
}
export async function deleteItem(item, user) {
  if (user.role !== "menro") throw refuse();
  await deleteDoc(doc(db, "inventoryItems", item.id));
}

// ---------- vehicles (saved in the "trucks" collection) ----------
const plateId = plate => plate.toUpperCase().replace(/[^A-Z0-9]+/g, "");
export async function addTruck({ plate, name, driver, status, note }, user) {
  if (!canManageInventory(user)) throw refuse();
  const p = text(plate, 20).toUpperCase();
  if (!plateId(p)) throw new Error("Please type the plate number.");
  const st = TRUCK_STATUS.includes(status) ? status : TRUCK_STATUS[0], t = now(), id = plateId(p);
  const ref = doc(db, "trucks", id);
  await runTransaction(db, async tx => {
    if ((await tx.get(ref)).exists()) throw new Error("A vehicle with this plate number is already listed.");
    tx.set(ref, {
      plate: p, name: text(name, 80), driver: text(driver, 80), status: st, note: text(note, 200),
      createdBy: user.name, createdAt: t, updatedBy: user.name, updatedAt: t,
      history: [{ at: t, by: user.name, type: "Added", note: text(driver, 80) ? "Driver: " + text(driver, 80) : "" }]
    });
  });
  return id;
}
export async function updateTruck(truck, { name, driver, status, note }, user) {
  if (!canManageInventory(user)) throw refuse();
  const next = { name: text(name, 80), driver: text(driver, 80), status: TRUCK_STATUS.includes(status) ? status : truck.status, note: text(note, 200) };
  const ref = doc(db, "trucks", truck.id);
  await runTransaction(db, async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error("This vehicle no longer exists.");
    const cur = snap.data(), labels = { name: "Vehicle", driver: "Driver", status: "Status", note: "Note" }, diffs = [];
    for (const k of Object.keys(next)) if ((cur[k] || "") !== next[k]) diffs.push(labels[k] + ": " + (cur[k] || "(none)") + " \u2192 " + (next[k] || "(none)"));
    if (!diffs.length) throw new Error("Nothing was changed.");
    const t = now();
    tx.update(ref, { ...next, updatedBy: user.name, updatedAt: t, history: [...arr(cur.history), { at: t, by: user.name, type: "Updated", note: diffs.join("; ") }] });
  });
}
export async function deleteTruck(truck, user) {
  if (user.role !== "menro") throw refuse();
  await deleteDoc(doc(db, "trucks", truck.id));
}