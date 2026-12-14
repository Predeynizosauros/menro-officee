// extras/inventory.js - the Inventory page (Jayson and Sir JC): seedlings and supplies, tools that are borrowed, and vehicles.
import { esc, fmtWhen, page } from "../core/ui.js";
import { errText } from "../core/images.js";
import {
  canManageInventory, onHand, outOf, STOCK_MOVES, TRUCK_STATUS, TOOL_PLACES,
  addItem, stockMove, borrowTool, returnTool, addUnits, setPlace, deleteItem, addTruck, updateTruck, deleteTruck
} from "../core/inventory.js";

const st = { tab: "stock", open: null, form: false };
const num = n => new Intl.NumberFormat("en-PH").format(n || 0);
const say = err => (err && err.code ? errText(err) : (err && err.message) || "Could not save.");
const blur = () => { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); };   // lets the page refresh after saving

// "Kept at" for tools: just type it. The list under the box only gives suggestions
// (the places in TOOL_PLACES and the places other tools already use).
const placeFields = (cur, items, required) => {
  const names = [...new Set([...TOOL_PLACES, ...items.filter(i => i.kind === "tool").map(i => String(i.place || "").trim())].filter(Boolean))];
  return `<input name="place" list="placeList" maxlength="60" placeholder="e.g. Office"${required ? " required" : ""} value="${esc(cur || "")}"><datalist id="placeList">${names.map(p => `<option value="${esc(p)}"></option>`).join("")}</datalist>`;
};
const placeValue = f => f.elements.namedItem("place").value;

function render(sec, ctx) {
  sec.dataset.inv = "1";
  const { user } = ctx, items = ctx.inventory || [], trucks = ctx.trucks || [];
  const can = canManageInventory(user);
  const again = () => render(sec, ctx);
  const item = st.open ? items.find(i => i.id === st.open) : null;
  const truck = st.open ? trucks.find(t => t.id === st.open) : null;
  if (item) return itemDetail(sec, ctx, item, again);
  if (truck) return truckDetail(sec, ctx, truck, again);
  st.open = null;

  const stock = items.filter(i => i.kind === "stock"), tools = items.filter(i => i.kind === "tool");
  const chip = (id, label, n) => `<button type="button" class="chip${st.tab === id ? " on" : ""}" data-tab="${id}">${label}<b>${n}</b></button>`;
  const newLabel = { stock: "+ New seedling / supply item", tools: "+ New tool", trucks: "+ New vehicle" }[st.tab];

  let table = "";
  if (st.tab === "stock") table = stock.length ? `<div class="tablewrap"><table><thead><tr><th>Item</th><th>On hand</th><th>Last updated</th></tr></thead><tbody>` +
    stock.map(i => `<tr class="click" data-item="${esc(i.id)}"><td>${esc(i.name)}</td><td><b>${num(i.qty)}</b> ${esc(i.unit)}</td><td>${fmtWhen(i.updatedAt)}</td></tr>`).join("") + `</tbody></table></div>` : '<p class="empty">No items yet. Add seedlings or supplies with the button above.</p>';
  if (st.tab === "tools") table = tools.length ? `<div class="tablewrap"><table><thead><tr><th>Tool</th><th>Kept at</th><th>Available</th><th>Borrowed</th><th>Total</th></tr></thead><tbody>` +
    tools.map(i => `<tr class="click" data-item="${esc(i.id)}"><td>${esc(i.name)}</td><td>${esc(i.place) || "-"}</td><td><b>${num(onHand(i))}</b></td><td>${outOf(i) ? `<span class="tag">${num(outOf(i))} out</span>` : "-"}</td><td>${num(i.total)}</td></tr>`).join("") + `</tbody></table></div>` : '<p class="empty">No tools yet. Add a tool, like a pala, with the button above.</p>';
  if (st.tab === "trucks") table = trucks.length ? `<div class="tablewrap"><table><thead><tr><th>Plate no.</th><th>Vehicle</th><th>Driver</th><th>Status</th></tr></thead><tbody>` +
    trucks.map(t => `<tr class="click" data-truck="${esc(t.id)}"><td><b>${esc(t.plate)}</b></td><td>${esc(t.name) || "-"}</td><td>${esc(t.driver) || "-"}</td><td><span class="tag${t.status === "Under repair" ? " late" : ""}">${esc(t.status)}</span></td></tr>`).join("") + `</tbody></table></div>` : '<p class="empty">No vehicles yet.</p>';

  page(sec, "Inventory", "Seedlings and supplies count down by themselves. Tools show where they are kept and who borrowed them. Vehicles show the plate number and the driver.",
    `${can ? `<div style="margin:-8px 0 16px"><button type="button" class="btn" id="invNew">${newLabel}</button></div>` : ""}
     <div id="invFormBox"></div>
     <div class="chips">${chip("stock", "Seedlings &amp; supplies", stock.length)}${chip("tools", "Tools", tools.length)}${chip("trucks", "Vehicles", trucks.length)}</div>
     <div class="card">${table}</div>`);

  // the "new ..." form
  const box = sec.querySelector("#invFormBox"), nb = sec.querySelector("#invNew");
  const openForm = () => {
    st.form = true;
    const fields = {
      stock: `<label>Item name<input name="name" maxlength="80" placeholder="e.g. Mangrove seedlings" required></label>
        <label>Unit<input name="unit" maxlength="30" placeholder="e.g. seedlings, sacks, pcs"></label>
        <label>Total<input name="amount" type="number" min="0" step="1" value="0" required></label>`,
      tools: `<label>Tool name<input name="name" maxlength="80" placeholder="e.g. Pala" required></label>
        <label>Total<input name="amount" type="number" min="0" step="1" value="1" required></label>
        <label>Kept at${placeFields("", items, true)}</label>`,
      trucks: `<label>Plate number<input name="plate" maxlength="20" placeholder="e.g. ABC 1234" required></label>
        <label>Vehicle (optional)<input name="name" maxlength="80" placeholder="e.g. Dump truck"></label>
        <label>Driver<input name="driver" maxlength="80"></label>
        <label>Status<select name="status">${TRUCK_STATUS.map(s => `<option>${esc(s)}</option>`).join("")}</select></label>
        <label>Note (optional)<input name="note" maxlength="200"></label>`
    }[st.tab];
    box.innerHTML = `<div class="card"><h3>${esc(newLabel.replace("+ ", ""))}</h3><form id="invForm" autocomplete="off"><div class="formrow">${fields}</div>
      <div class="tp-actions" style="justify-content:flex-start"><button class="btn" type="submit">Save</button><button type="button" class="btn alt" id="invCancel">Cancel</button></div>
      <p class="note" id="invMsg" role="status"></p></form></div>`;
    const f = box.querySelector("#invForm"), msg = box.querySelector("#invMsg");
    f.elements[0].focus();
    box.querySelector("#invCancel").onclick = () => { st.form = false; box.innerHTML = ""; };
    f.onsubmit = async e => {
      e.preventDefault(); blur();
      const btn = f.querySelector('button[type="submit"]'); btn.disabled = true;
      try {
        if (st.tab === "trucks") st.open = await addTruck({ plate: f.plate.value, name: f.elements.name.value, driver: f.driver.value, status: f.status.value, note: f.note.value }, user);
        else st.open = await addItem({ name: f.elements.name.value, kind: st.tab === "tools" ? "tool" : "stock", unit: f.unit ? f.unit.value : "", amount: f.amount.value, place: st.tab === "tools" ? placeValue(f) : "" }, user);
        st.form = false; again();
      } catch (err) { msg.textContent = say(err); btn.disabled = false; }
    };
  };
  if (nb) nb.onclick = openForm;
  if (st.form && nb) openForm();

  sec.onclick = e => {
    const t = e.target.closest("[data-tab]"); if (t) { st.tab = t.dataset.tab; st.form = false; return again(); }
    const r = e.target.closest("[data-item],[data-truck]");
    if (r) { st.open = r.dataset.item || r.dataset.truck; again(); window.scrollTo(0, 0); }
  };
}

// one line of an item's history
const histLine = (h, signed) => {
  const q = h.qty ? ` <span>${signed ? (h.code === "in" || h.code === "units" || h.code === "return" ? "+" : (h.code === "created" ? "" : "\u2212")) : ""}${num(h.qty)}</span>` : "";
  const who = [h.who, h.activity].filter(Boolean).map(esc).join(" &middot; ");
  return `<li><b>${esc(h.type || "Update")}</b>${q}${who ? ` <span>${who}</span>` : ""}${h.note ? `<p>${esc(h.note)}</p>` : ""}<small>${fmtWhen(h.at)} - ${esc(h.by)}</small></li>`;
};

function itemDetail(sec, ctx, item, again) {
  const { user } = ctx, can = canManageInventory(user), isJC = user.role === "menro";
  const log = Array.isArray(item.log) ? item.log : [];
  const hist = [...log].reverse().map(h => histLine(h, true)).join("") || '<li class="empty">No history yet.</li>';
  const q = s => sec.querySelector(s);
  const back = `<div class="tk-head"><div><h2>${esc(item.name)}</h2><p class="tk-sub">${item.kind === "tool" ? "Tool" : "Seedlings / supplies"}</p></div><button type="button" class="btn alt" id="invBack">&larr; Back</button></div>`;
  const del = isJC ? '<div style="margin-top:14px"><button type="button" class="btn alt lw-danger" id="invDel">Delete this item</button></div>' : "";
  let body = "";

  if (item.kind === "stock") {
    const tot = { in: 0, given: 0, used: 0, dead: 0 }; let start = 0;
    log.forEach(h => { if (h.code === "created") start = h.qty || 0; else if (tot[h.code] !== undefined) tot[h.code] += h.qty || 0; });
    body = `<div class="card"><h3>On hand: <b>${num(item.qty)}</b> ${esc(item.unit)}</h3>
      <div class="tablewrap"><table><thead><tr><th>Received</th><th>Given out</th><th>Used in activities</th><th>Died / lost</th></tr></thead>
        <tbody><tr><td>${num(start + tot.in)}</td><td>${num(tot.given)}</td><td>${num(tot.used)}</td><td>${num(tot.dead)}</td></tr></tbody></table></div>
      ${can ? `<form id="invMove" autocomplete="off" style="margin-top:14px"><div class="formrow">
        <label>What happened<select name="type">${STOCK_MOVES.map(m => `<option value="${m.id}">${esc(m.label)}</option>`).join("")}</select></label>
        <label>How many<input name="qty" type="number" min="1" step="1" required></label>
        <label>Name (who asked for it)<input name="who" maxlength="80"></label>
        <label>Location<input name="activity" maxlength="120"></label>
        <label>Note (optional)<input name="note" maxlength="200"></label></div>
        <div class="tp-actions" style="justify-content:flex-start"><button class="btn" type="submit">Save</button></div></form>` : ""}
      <p class="note" id="invMsg" role="status"></p></div>`;
  } else {
    const out = Array.isArray(item.out) ? item.out : [];
    body = `<div class="card"><h3>Available: <b>${num(onHand(item))}</b> of ${num(item.total)}</h3>
      <p class="note" style="margin:6px 0 10px">Kept at: <b>${esc(item.place) || "not set"}</b></p>
      ${can ? `<form id="invPlace" autocomplete="off"><div class="formrow"><label>Change where it is kept${placeFields(item.place || "", ctx.inventory || [], false)}</label></div>
        <div class="tp-actions" style="justify-content:flex-start"><button class="btn alt" type="submit">Save place</button></div></form>` : ""}
      ${out.length ? `<div class="tablewrap" style="margin-top:12px"><table><thead><tr><th>Borrowed</th><th>Who</th><th>Location</th><th>Since</th>${can ? "<th></th>" : ""}</tr></thead><tbody>` +
        out.map(o => `<tr><td><b>${num(o.qty)}</b></td><td>${esc(o.who) || "-"}</td><td>${esc(o.activity) || "-"}</td><td>${fmtWhen(o.at)}</td>${can ? `<td><button type="button" class="tk-act" data-ret="${esc(o.id)}">Returned</button> <button type="button" class="tk-act" data-lost="${esc(o.id)}">Lost / broken</button></td>` : ""}</tr>`).join("") + `</tbody></table></div>` : '<p class="note" style="margin-top:12px">Nothing is borrowed right now.</p>'}
      ${can ? `<h3 style="margin-top:16px">Someone is borrowing it</h3><form id="invBorrow" autocomplete="off"><div class="formrow">
        <label>How many<input name="qty" type="number" min="1" step="1" required value="1"></label>
        <label>Name (who is borrowing)<input name="who" maxlength="80"></label>
        <label>Location<input name="activity" maxlength="120"></label>
        <label>Note (optional)<input name="note" maxlength="200"></label></div>
        <div class="tp-actions" style="justify-content:flex-start"><button class="btn" type="submit">Save</button></div></form>
        <h3 style="margin-top:16px">We got more of this tool</h3><form id="invUnits" autocomplete="off"><div class="formrow">
        <label>How many more<input name="qty" type="number" min="1" step="1" required></label>
        <label>Note (optional)<input name="note" maxlength="200"></label></div>
        <div class="tp-actions" style="justify-content:flex-start"><button class="btn alt" type="submit">Add</button></div></form>` : ""}
      <p class="note" id="invMsg" role="status"></p></div>`;
  }
  sec.innerHTML = back + body + `<div class="card"><h3>History</h3><ul class="hist">${hist}</ul>${del}</div>`;

  const msg = q("#invMsg");
  const run = async (fn, btn) => { blur(); if (btn) btn.disabled = true; msg.textContent = ""; try { await fn(); } catch (err) { msg.textContent = say(err); if (btn) btn.disabled = false; } };
  q("#invBack").onclick = () => { st.open = null; again(); };
  if (q("#invDel")) q("#invDel").onclick = async () => {
    if (!confirm("Delete \"" + item.name + "\" and all its history? This cannot be undone.")) return;
    try { await deleteItem(item, user); st.open = null; again(); } catch (err) { msg.textContent = say(err); }
  };
  const move = q("#invMove");
  if (move) move.onsubmit = e => { e.preventDefault(); run(() => stockMove(item, move.type.value, move.qty.value, { who: move.who.value, activity: move.activity.value, note: move.note.value }, user), move.querySelector("button")); };
  const place = q("#invPlace");
  if (place) place.onsubmit = e => { e.preventDefault(); run(() => setPlace(item, placeValue(place), user), place.querySelector("button")); };
  const borrow = q("#invBorrow");
  if (borrow) borrow.onsubmit = e => { e.preventDefault(); run(() => borrowTool(item, borrow.qty.value, { who: borrow.who.value, activity: borrow.activity.value, note: borrow.note.value }, user), borrow.querySelector("button")); };
  const units = q("#invUnits");
  if (units) units.onsubmit = e => { e.preventDefault(); run(() => addUnits(item, units.qty.value, units.note.value, user), units.querySelector("button")); };
  sec.querySelectorAll("[data-ret],[data-lost]").forEach(b => b.onclick = () => {
    const id = b.dataset.ret || b.dataset.lost, lost = !!b.dataset.lost, o = (item.out || []).find(x => x.id === id); if (!o) return;
    const n = o.qty === 1 ? 1 : prompt((lost ? "How many are lost or broken?" : "How many are being returned?") + " (up to " + o.qty + ")", String(o.qty));
    if (n === null) return;
    run(() => returnTool(item, id, n, lost, user));
  });
}

function truckDetail(sec, ctx, truck, again) {
  const { user } = ctx, can = canManageInventory(user), isJC = user.role === "menro";
  const hist = [...(Array.isArray(truck.history) ? truck.history : [])].reverse().map(h => `<li><b>${esc(h.type)}</b>${h.note ? `<p>${esc(h.note)}</p>` : ""}<small>${fmtWhen(h.at)} - ${esc(h.by)}</small></li>`).join("") || '<li class="empty">No history yet.</li>';
  sec.innerHTML = `<div class="tk-head"><div><h2>${esc(truck.plate)}</h2><p class="tk-sub">${esc(truck.name) || "Vehicle"}</p></div><button type="button" class="btn alt" id="invBack">&larr; Back</button></div>
    <div class="card"><h3>Driver: ${esc(truck.driver) || "(none yet)"}</h3>
      ${can ? `<form id="invTruck" autocomplete="off"><div class="formrow">
        <label>Vehicle<input name="name" maxlength="80" value="${esc(truck.name || "")}"></label>
        <label>Driver<input name="driver" maxlength="80" value="${esc(truck.driver || "")}"></label>
        <label>Status<select name="status">${TRUCK_STATUS.map(s => `<option${s === truck.status ? " selected" : ""}>${esc(s)}</option>`).join("")}</select></label>
        <label>Note (optional)<input name="note" maxlength="200" value="${esc(truck.note || "")}"></label></div>
        <div class="tp-actions" style="justify-content:flex-start"><button class="btn" type="submit">Save changes</button></div></form>`
        : `<p class="note">Status: ${esc(truck.status)}${truck.note ? " &middot; " + esc(truck.note) : ""}</p>`}
      <p class="note" id="invMsg" role="status"></p></div>
    <div class="card"><h3>History</h3><ul class="hist">${hist}</ul>${isJC ? '<div style="margin-top:14px"><button type="button" class="btn alt lw-danger" id="invDel">Delete this vehicle</button></div>' : ""}</div>`;
  const q = s => sec.querySelector(s), msg = q("#invMsg");
  q("#invBack").onclick = () => { st.open = null; again(); };
  if (q("#invDel")) q("#invDel").onclick = async () => {
    if (!confirm("Delete vehicle " + truck.plate + " and its history? This cannot be undone.")) return;
    try { await deleteTruck(truck, user); st.open = null; again(); } catch (err) { msg.textContent = say(err); }
  };
  const f = q("#invTruck");
  if (f) f.onsubmit = async e => {
    e.preventDefault(); blur();
    const btn = f.querySelector("button"); btn.disabled = true; msg.textContent = "";
    try { await updateTruck(truck, { name: f.elements.name.value, driver: f.driver.value, status: f.status.value, note: f.note.value }, user); }
    catch (err) { msg.textContent = say(err); btn.disabled = false; }
  };
}

// Do not redraw while someone is typing in this page (a snapshot from another account would wipe the form).
export const inventoryPage = { id: "inventory", label: "Inventory", render,
  hold: () => st.form || !!(document.activeElement && document.activeElement.closest && document.activeElement.closest("[data-inv]") && /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName)) };