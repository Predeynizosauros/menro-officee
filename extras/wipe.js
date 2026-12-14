// extras/wipe.js - TEMPORARY. Deletes test data. REMOVE THIS FILE before real use.
import { page } from "../core/ui.js";
import { db } from "../core/firebase.js";
import { collection, getDocs, writeBatch } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const GROUPS = [
  ["Letters + photos", ["letters", "letterImages"]],
  ["Inspection / outgoing / reports + photos", ["documents", "reportPhotos"]],
  ["Schedule events", ["events"]],
  ["Purchase requests + photos", ["purchaseRequests", "prPhotos"]],
  ["Nests + photos", ["nests", "nestPhotos"]],
  ["Inventory + trucks", ["inventoryItems", "trucks"]],
  ["Workers + attendance", ["workers", "attendance"]],
  ["Payroll batches + amounts", ["payrollTracking", "payrollAmounts"]],
  ["Payroll yearly budget", ["payrollBudgets"]],
  ["Budget expenses", ["budgetExpenses"]],
  ["Budget lines", ["budgetLines"]],
  ["Client ratings + comments", ["feedback", "feedbackComments"]],
  ["Tasks", ["tasks"]]
];
// "settings" is NOT here on purpose (it holds the default signatures).

async function wipe(name) {
  const snap = await getDocs(collection(db, name));
  let n = 0;
  for (let i = 0; i < snap.docs.length; i += 400) {
    const b = writeBatch(db);
    snap.docs.slice(i, i + 400).forEach(d => b.delete(d.ref));
    await b.commit();
    n += Math.min(400, snap.docs.length - i);
  }
  return n;
}

export const wipePage = {
  id: "wipe",
  label: "Wipe test data",
  static: true,
  render: (sec, ctx) => {
    if (ctx.user.email !== "jc@menro.test") { sec.innerHTML = "<p class='empty'>Not allowed.</p>"; return; }
    page(sec, "Wipe test data", "TEMPORARY. Deletes everything in the checked groups. This cannot be undone.",
      `<div class="card">
        <label style="display:block;margin:6px 0"><input type="checkbox" id="wipeAll"> <b>Select all</b></label>
        ${GROUPS.map(([t], i) => `<label style="display:block;margin:6px 0"><input type="checkbox" data-i="${i}"> ${t}</label>`).join("")}
        <label>Type DELETE to confirm<input id="wipeOk" autocomplete="off"></label>
        <button type="button" class="btn" id="wipeGo">Delete checked</button>
        <p class="note" id="wipeOut"></p>
      </div>`);
    const out = sec.querySelector("#wipeOut");
    sec.querySelector("#wipeAll").onchange = e => sec.querySelectorAll("[data-i]").forEach(c => { c.checked = e.target.checked; });
    sec.querySelector("#wipeGo").onclick = async e => {
      const picked = [...sec.querySelectorAll("[data-i]:checked")].flatMap(c => GROUPS[c.dataset.i][1]);
      if (!picked.length) { out.textContent = "Check at least one group."; return; }
      if (sec.querySelector("#wipeOk").value !== "DELETE") { out.textContent = "Type DELETE first."; return; }
      e.target.disabled = true; out.textContent = "Deleting...";
      const log = [];
      for (const name of picked) {
        try { log.push(name + ": " + await wipe(name) + " deleted"); }
        catch (err) { log.push(name + ": FAILED (" + (err.code || err.message) + ")"); }
      }
      out.innerHTML = log.join("<br>");
      e.target.disabled = false;
    };
  }
};