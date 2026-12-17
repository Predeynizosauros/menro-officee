// extras/payroll.js - batch-level payroll tracking: location, total amount, Done, and yearly budget.
// No employee names, attendance, or individual pay are recorded.
import { esc, fmtWhen, page } from "../core/ui.js";
import {
  PAYROLL_GROUPS, PAYROLL_CUTOFFS, PAYROLL_LOCATIONS, DONE, PAYROLL_LINE, payrollLineId,
  createPayroll, updatePayroll, updatePayrollAmount, markDone, reopenPayroll, setPayrollBudget,
  deletePayroll, payrollSummary, repairDeletedPayrollCharges
} from "../core/payroll.js";
import { errText } from "../core/images.js";

const state = { email: "", form: false, budgetForm: false, open: null, year: null, repairMessage: "" };
const cutoffLabel = id => PAYROLL_CUTOFFS.find(item => item.id === id)?.label || id;
const monthLabel = month => {
  const [year, number] = month.split("-").map(Number);
  return new Intl.DateTimeFormat("en-PH", { month: "long", year: "numeric", timeZone: "UTC" })
    .format(new Date(Date.UTC(year, number - 1, 1)));
};
const peso = n => new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" }).format(n);
const money = n => (n === null || n === undefined || n === "") ? "-" : peso(Number(n));
const thisYear = () => Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Manila", year: "numeric" }).format(new Date()));
const remainingCell = n => n === null ? "-" : n < 0
  ? `<b style="color:#b3453a">${esc(peso(n))}</b> <small>over budget</small>`
  : `<b>${esc(peso(n))}</b>`;

function budgetCard(canManage, year, years, line, amounts, repairMessage) {
  const r = payrollSummary(year, line, amounts);
  const amountIds = new Set(amounts.map(item => item.id));
  const missingCharges = line && Array.isArray(line.breakdown)
    ? line.breakdown.filter(entry => entry.payId && !entry.voided && !amountIds.has(entry.payId))
    : [];
  return `<div class="card"><h3>Budget: ${esc(PAYROLL_LINE)} (whole MENRO office)</h3>
    <div class="row"><label style="max-width:160px">Year<select id="payrollYear">${years.map(y => `<option value="${esc(y)}"${y === year ? " selected" : ""}>${esc(y)}</option>`).join("")}</select></label></div>
    <div class="tablewrap"><table><thead><tr><th>Budget for ${year}</th><th>Used</th><th>Remaining</th></tr></thead><tbody>
      <tr><td><b>${esc(money(r.budget))}</b></td><td><b>${esc(money(r.used))}</b></td><td>${remainingCell(r.remaining)}</td></tr></tbody></table></div>
    <div class="tablewrap" style="margin-top:12px"><table><thead><tr><th>Payroll per group</th><th>Total amount</th></tr></thead><tbody>` +
    r.byGroup.map(g => `<tr><td>${esc(g.group)}</td><td>${esc(money(g.used))}</td></tr>`).join("") +
    `</tbody></table></div>
    ${line ? "" : `<p class="note">The "${esc(PAYROLL_LINE)}" budget line for ${esc(year)} is not set up yet. Sir JC adds it in Budget monitoring, under the General fund.</p>`}
    <p class="note" style="margin:10px 0 0">Each payroll batch is charged to this line when created, using the payroll month's year.</p>
    ${canManage && (missingCharges.length || repairMessage) ? `<div style="margin-top:12px">${missingCharges.length ? `<button type="button" class="btn alt" id="payrollRepairCharges">Repair deleted payroll charges (${missingCharges.length})</button>` : ""}<p class="note" id="payrollRepairMsg" role="status">${esc(repairMessage)}</p></div>` : ""}
    ${canManage && line ? `<div style="margin-top:12px"><button type="button" class="btn alt" id="budgetNew">Set budget for ${esc(year)}</button></div>` : ""}
    <div id="budgetFormBox"></div></div>`;
}

function render(sec, context) {
  const { user, payrolls, payrollError } = context;
  const amounts = context.amounts || [];
  const amountOf = id => amounts.find(a => a.id === id)?.amount;
  const canManage = user.role === "payroll";
  const email = String(user.email || "").toLowerCase();
  if (state.email !== email) {
    Object.assign(state, { email, form: false, budgetForm: false, open: null, year: null, repairMessage: "" });
  }
  if (!canManage) { state.form = false; state.budgetForm = false; }
  const currentYear = thisYear();
  if (state.year === null) state.year = currentYear;
  const again = () => render(sec, context);
  const batch = state.open ? payrolls.find(item => item.id === state.open) : null;
  if (batch) return detail(sec, user, batch, again, amountOf(batch.id), context.onPayrollDeleted);
  state.open = null;

  const years = canManage
    ? [currentYear - 1, currentYear, currentYear + 1]
    : [...new Set([
      currentYear, state.year,
      ...(context.budgetLines || []).map(line => Number(line.year)),
      ...amounts.map(item => Number(String(item.month).slice(0, 4))),
      ...payrolls.map(item => Number(String(item.month).slice(0, 4)))
    ].filter(year => Number.isInteger(year) && year >= 2020 && year <= 2100))].sort((a, b) => b - a);
  if (!years.includes(state.year)) state.year = currentYear;
  const lines = [...(context.payrollLines || []), ...(context.budgetLines || [])];
  const budgetLine = lines.find(line => line.id === payrollLineId(state.year));

  const list = [...payrolls].sort((a, b) => String(b.month).localeCompare(String(a.month)) || String(b.updatedAt).localeCompare(String(a.updatedAt)));
  page(sec, "Payroll tracking", "Track each group's payroll cutoff as it moves between offices. Payroll amounts are charged to the Other General Services budget line for the payroll month's year. No employee names, attendance, or individual pay are recorded.",
    `${canManage ? `<div style="margin:-8px 0 16px"><button type="button" class="btn" id="payrollNew">+ New payroll batch</button></div>` : ""}
      <div id="payrollFormBox"></div>
      ${budgetCard(canManage, state.year, years, budgetLine, amounts, state.repairMessage)}
      <div class="card">${payrollError ? `<p class="empty">Could not load payroll batches (${esc(payrollError)}).</p>` : list.length ? `<div class="tablewrap"><table><thead><tr><th>Payroll batch</th><th>Amount</th><th>Where it is now</th><th>Last updated</th></tr></thead><tbody>` +
        list.map(item => `<tr class="click" data-payroll="${esc(item.id)}"><td>${esc(item.group)} &middot; ${esc(monthLabel(item.month))} &middot; ${esc(cutoffLabel(item.cutoff))}</td><td>${esc(money(amountOf(item.id)))}</td><td>${item.location === DONE ? `<span class="sb" data-s="Done">Done</span>` : esc(item.location)}</td><td>${fmtWhen(item.updatedAt)}</td></tr>`).join("") +
        `</tbody></table></div>` : '<p class="empty">No payroll batches yet.</p>'}</div>`);

  // year picker
  sec.querySelector("#payrollYear").onchange = e => {
    state.year = Number(e.target.value);
    state.budgetForm = false;
    state.repairMessage = "";
    again();
  };

  const repairButton = sec.querySelector("#payrollRepairCharges");
  if (repairButton) repairButton.onclick = async () => {
    repairButton.disabled = true;
    try {
      const count = await repairDeletedPayrollCharges(budgetLine, user);
      state.repairMessage = count
        ? `Repaired ${count} deleted payroll ${count === 1 ? "charge" : "charges"}; Used has been updated.`
        : "No deleted payroll charges needed repair.";
      again();
    } catch (error) {
      state.repairMessage = errText(error);
      again();
    }
  };

  // set yearly budget (one for the whole office)
  const budgetBox = sec.querySelector("#budgetFormBox");
  const budgetButton = sec.querySelector("#budgetNew");
  if (budgetButton) budgetButton.onclick = () => {
    state.budgetForm = true;
    const current = budgetLine.amount ?? "";
    budgetBox.innerHTML = `<form id="budgetForm" autocomplete="off" style="margin-top:12px">
      <div class="formrow"><label>Budget for ${state.year} (PHP)<input name="amount" type="number" min="0" step="0.01" required value="${esc(current)}"></label></div>
      <div class="tp-actions" style="justify-content:flex-start"><button class="btn" type="submit">Save budget</button><button type="button" class="btn alt" id="budgetCancel">Cancel</button></div>
      <p class="note" id="budgetMsg" role="status"></p></form>`;
    const form = budgetBox.querySelector("#budgetForm"), msg = budgetBox.querySelector("#budgetMsg");
    form.amount.focus();
    budgetBox.querySelector("#budgetCancel").onclick = () => { state.budgetForm = false; budgetBox.innerHTML = ""; };
    form.onsubmit = async event => {
      event.preventDefault();
      const submit = form.querySelector('button[type="submit"]');
      submit.disabled = true;
      try {
        await setPayrollBudget({ year: state.year, amount: form.amount.value }, user);
        state.budgetForm = false;
        again();
      } catch (error) {
        msg.textContent = errText(error);
        submit.disabled = false;
      }
    };
  };
  if (state.budgetForm && budgetButton) budgetButton.click();

  // new payroll batch
  const box = sec.querySelector("#payrollFormBox");
  const newButton = sec.querySelector("#payrollNew");
  if (newButton) newButton.onclick = () => {
    state.form = true;
    box.innerHTML = `<div class="card"><h3>New payroll batch</h3><form id="payrollForm" autocomplete="off">
      <div class="formrow"><label>Group<select name="group" required>${PAYROLL_GROUPS.map(group => `<option>${esc(group)}</option>`).join("")}</select></label>
      <label>Payroll month<input name="month" type="month" required></label>
      <label>Cutoff<select name="cutoff" required>${PAYROLL_CUTOFFS.map(item => `<option value="${esc(item.id)}">${esc(item.label)}</option>`).join("")}</select></label>
      <label>Total amount (PHP)<input name="amount" type="number" min="0" step="0.01" required></label></div>
      <p class="note">The amount is charged to the Other General Services budget line of the payroll month's year.</p>
      <div class="tp-actions" style="justify-content:flex-start"><button class="btn" type="submit">Create batch</button><button type="button" class="btn alt" id="payrollCancel">Cancel</button></div>
      <p class="note" id="payrollMsg" role="status"></p></form></div>`;
    const form = box.querySelector("#payrollForm"), msg = box.querySelector("#payrollMsg");
    form.querySelector('[name="month"]').focus();
    box.querySelector("#payrollCancel").onclick = () => { state.form = false; box.innerHTML = ""; };
    form.onsubmit = async event => {
      event.preventDefault();
      const submit = form.querySelector('button[type="submit"]');
      submit.disabled = true;
      try {
        const batch = await createPayroll({ group: form.group.value, month: form.month.value, cutoff: form.cutoff.value, amount: form.amount.value }, user);
        state.form = false;
        if (context.onPayrollCreated) context.onPayrollCreated(batch);
        again();
      } catch (error) {
        msg.textContent = errText(error);
        submit.disabled = false;
      }
    };
  };
  if (state.form && newButton) newButton.click();
  sec.onclick = event => {
    const row = event.target.closest("[data-payroll]");
    if (row) { state.open = row.dataset.payroll; again(); window.scrollTo(0, 0); }
  };
}

function detail(sec, user, batch, again, amount, onDeleted) {
  const canManage = user.role === "payroll";
  const isDone = batch.location === DONE;
  const visited = new Set((Array.isArray(batch.history) ? batch.history : []).flatMap(item => [item.from, item.to]).filter(Boolean));
  visited.add(batch.location);
  const history = [...(Array.isArray(batch.history) ? batch.history : [])].reverse()
    .map(item => `<li><b>${item.from ? (item.to === DONE ? "Done" : "Moved") : "Created"}</b>${item.from ? ` <span>${esc(item.from)} &rarr; ${esc(item.to)}</span>` : ` <span>Started at ${esc(item.to)}</span>`}<small>${fmtWhen(item.at)} - ${esc(item.by)}</small></li>`).join("");
  sec.innerHTML = `<div class="tk-head"><div><h2>${esc(batch.group)} payroll</h2><p class="tk-sub">${esc(monthLabel(batch.month))} &middot; ${esc(cutoffLabel(batch.cutoff))}${isDone ? ' &middot; <span class="sb" data-s="Done">Done</span>' : ""}</p></div><div style="display:flex;gap:8px;align-items:center">${canManage ? '<button type="button" class="btn alt lw-danger" id="payrollDelete">Delete batch</button>' : ""}<button type="button" class="btn alt" id="payrollBack">&larr; Back</button></div></div>
    <div class="card"><h3>Total amount: ${esc(money(amount))}</h3>
      ${canManage && !isDone ? `<div class="dctl"><label>Change amount (PHP)<input id="payrollAmount" type="number" min="0" step="0.01" value="${esc(amount ?? "")}"></label>
        <button type="button" class="btn" id="payrollAmountSave">Save amount</button></div><p class="note">Changing the amount also updates the Other General Services budget line.</p>` : ""}
      ${canManage && isDone ? '<p class="note">This payroll is done. Reopen it to change the amount.</p>' : ""}
      <p class="note" id="payrollAmountMsg" role="status"></p></div>
    <div class="card"><h3>${isDone ? "This payroll is done" : "Where it is now: " + esc(batch.location)}</h3>
      <div class="trk">${[...PAYROLL_LOCATIONS, DONE].map(location => `<span class="${location === batch.location ? "c" : visited.has(location) ? "v" : ""}">${esc(location)}</span>`).join("")}</div>
      ${canManage ? (isDone
        ? `<div class="dctl"><button type="button" class="btn alt" id="payrollReopen">Reopen</button></div>`
        : `<div class="dctl"><label>Move payroll to<select id="payrollLocation">${PAYROLL_LOCATIONS.map(location => `<option${location === batch.location ? " selected" : ""}>${esc(location)}</option>`).join("")}</select></label>
          <button type="button" class="btn" id="payrollUpdate">Update location</button>
          <button type="button" class="btn" id="payrollDone">Mark as done</button></div>`)
        : '<p class="note">View-only. Alan manages payroll batches and location updates.</p>'}
      <p class="note" id="payrollMsg" role="status"></p></div>
    <div class="card"><h3>Location history</h3><ul class="hist">${history || '<li>No location history.</li>'}</ul></div>`;
  const q = selector => sec.querySelector(selector);
  q("#payrollBack").onclick = () => { state.open = null; again(); };
  if (q("#payrollDelete")) q("#payrollDelete").onclick = async () => {
    if (!confirm("Move this payroll batch to Trash? You can restore it for 30 days. It will not be included in budget totals while in Trash.")) return;
    const button = q("#payrollDelete"), msg = q("#payrollMsg");
    button.disabled = true;
    try {
      await deletePayroll(batch, user);
      if (onDeleted) onDeleted(batch);
      state.open = null;
      again();
    } catch (error) {
      msg.textContent = errText(error);
      button.disabled = false;
    }
  };
  if (q("#payrollAmountSave")) q("#payrollAmountSave").onclick = async () => {
    const button = q("#payrollAmountSave"), msg = q("#payrollAmountMsg");
    button.disabled = true;
    try { await updatePayrollAmount(batch, q("#payrollAmount").value, user); msg.textContent = "Amount saved."; button.disabled = false; }
    catch (error) { msg.textContent = errText(error); button.disabled = false; }
  };
  if (q("#payrollUpdate")) q("#payrollUpdate").onclick = async () => {
    const button = q("#payrollUpdate"), msg = q("#payrollMsg");
    button.disabled = true;
    try { await updatePayroll(batch, q("#payrollLocation").value, user); }
    catch (error) { msg.textContent = errText(error); button.disabled = false; }
  };
  if (q("#payrollDone")) q("#payrollDone").onclick = async () => {
    if (!confirm("Mark this payroll as done?")) return;
    const button = q("#payrollDone"), msg = q("#payrollMsg");
    button.disabled = true;
    try { await markDone(batch, user); }
    catch (error) { msg.textContent = errText(error); button.disabled = false; }
  };
  if (q("#payrollReopen")) q("#payrollReopen").onclick = async () => {
    if (!confirm("Reopen this payroll? It goes back to the office it was in before.")) return;
    const button = q("#payrollReopen"), msg = q("#payrollMsg");
    button.disabled = true;
    try { await reopenPayroll(batch, user); }
    catch (error) { msg.textContent = errText(error); button.disabled = false; }
  };
}

export const payrollPage = { id: "payroll", label: "Payroll tracking", render, hold: () => state.form || state.budgetForm };