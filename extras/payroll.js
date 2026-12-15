// extras/payroll.js - batch-level payroll tracking: location, total amount, Done, and yearly budget.
// No employee names, attendance, or individual pay are recorded.
import { esc, fmtWhen, page } from "../core/ui.js";
import {
  PAYROLL_GROUPS, PAYROLL_CUTOFFS, PAYROLL_LOCATIONS, DONE,
  createPayroll, updatePayroll, updatePayrollAmount, markDone, reopenPayroll, setBudget, deletePayrollBudget, budgetSummary
} from "../core/payroll.js";
import { errText } from "../core/images.js";

const state = { form: false, budgetForm: false, open: null, year: null };
const cutoffLabel = id => PAYROLL_CUTOFFS.find(item => item.id === id)?.label || id;
const monthLabel = month => {
  const [year, number] = month.split("-").map(Number);
  return new Intl.DateTimeFormat("en-PH", { month: "long", year: "numeric", timeZone: "UTC" })
    .format(new Date(Date.UTC(year, number - 1, 1)));
};
const peso = n => new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" }).format(n);
const money = n => (n === null || n === undefined || n === "") ? "-" : peso(Number(n));
const remainingCell = n => n === null ? "-" : n < 0
  ? `<b style="color:#b3453a">${esc(peso(n))}</b> <small>over budget</small>`
  : `<b>${esc(peso(n))}</b>`;

function budgetCard(canManage, year, years, budgets, payrolls) {
  const r = budgetSummary(year, budgets, payrolls);
  return `<div class="card"><h3>Yearly budget (whole MENRO office)</h3>
    <div class="row"><label style="max-width:160px">Year<select id="payrollYear">${years.map(y => `<option${y === year ? " selected" : ""}>${y}</option>`).join("")}</select></label></div>
    <div class="tablewrap"><table><thead><tr><th>Budget for ${year}</th><th>Used</th><th>Remaining</th></tr></thead><tbody>
      <tr><td><b>${esc(money(r.budget))}</b></td><td><b>${esc(money(r.used))}</b></td><td>${remainingCell(r.remaining)}</td></tr></tbody></table></div>
    <div class="tablewrap" style="margin-top:12px"><table><thead><tr><th>Used per group</th><th>Amount</th></tr></thead><tbody>` +
    r.byGroup.map(g => `<tr><td>${esc(g.group)}</td><td>${esc(money(g.used))}</td></tr>`).join("") +
    `</tbody></table></div>
    <p class="note" style="margin:10px 0 0">Used = total of all payroll batches in ${year}, across every group.</p>
    ${canManage ? `<div style="margin-top:12px"><button type="button" class="btn alt" id="budgetNew">Set yearly budget</button> <button type="button" class="btn alt" id="payrollDelete2026">Delete 2026 payroll budget</button></div>` : ""}
    <div id="budgetFormBox"></div></div>`;
}

function render(sec, context) {
  const { user, payrolls, payrollError } = context;
  const budgets = context.budgets || [];
  const amounts = context.amounts || [];
  const amountOf = id => amounts.find(a => a.id === id)?.amount;
  const canManage = user.role === "payroll";
  if (!canManage) { state.form = false; state.budgetForm = false; }
  if (state.year === null) state.year = 2027;
  const again = () => render(sec, context);
  const batch = state.open ? payrolls.find(item => item.id === state.open) : null;
  if (batch) return detail(sec, user, batch, again, amountOf(batch.id));
  state.open = null;

  const years = [...new Set([
    2027, state.year,
    ...budgets.map(b => b.year),
    ...payrolls.map(p => Number(String(p.month).slice(0, 4)))
  ].filter(year => Number.isFinite(year) && year >= 2027))].sort((a, b) => b - a);

  const list = [...payrolls].sort((a, b) => String(b.month).localeCompare(String(a.month)) || String(b.updatedAt).localeCompare(String(a.updatedAt)));
  page(sec, "Payroll tracking", "Track each group's payroll cutoff as it moves between offices, its total amount, and the office's yearly budget left. No employee names, attendance, or individual pay are recorded.",
    `${canManage ? `<div style="margin:-8px 0 16px"><button type="button" class="btn" id="payrollNew">+ New payroll batch</button></div>` : ""}
      <div id="payrollFormBox"></div>
      ${budgetCard(canManage, state.year, years, budgets, amounts)}
      <div class="card">${payrollError ? `<p class="empty">Could not load payroll batches (${esc(payrollError)}).</p>` : list.length ? `<div class="tablewrap"><table><thead><tr><th>Payroll batch</th><th>Amount</th><th>Where it is now</th><th>Last updated</th></tr></thead><tbody>` +
        list.map(item => `<tr class="click" data-payroll="${esc(item.id)}"><td>${esc(item.group)} &middot; ${esc(monthLabel(item.month))} &middot; ${esc(cutoffLabel(item.cutoff))}</td><td>${esc(money(amountOf(item.id)))}</td><td>${item.location === DONE ? `<span class="sb" data-s="Done">Done</span>` : esc(item.location)}</td><td>${fmtWhen(item.updatedAt)}</td></tr>`).join("") +
        `</tbody></table></div>` : '<p class="empty">No payroll batches yet.</p>'}</div>`);

  // year picker
  sec.querySelector("#payrollYear").onchange = e => { state.year = Number(e.target.value); again(); };

  const payrollDelete2026 = sec.querySelector("#payrollDelete2026");
  if (payrollDelete2026) payrollDelete2026.onclick = async () => {
    if (!confirm("Permanently delete the 2026 payroll office budget? Payroll batches and their amounts will be kept.")) return;
    payrollDelete2026.disabled = true;
    try {
      await deletePayrollBudget(2026, user);
      state.year = 2027;
      again();
    } catch (error) {
      alert(errText(error));
      payrollDelete2026.disabled = false;
    }
  };

  // set yearly budget (one for the whole office)
  const budgetBox = sec.querySelector("#budgetFormBox");
  const budgetButton = sec.querySelector("#budgetNew");
  if (budgetButton) budgetButton.onclick = () => {
    state.budgetForm = true;
    const current = budgets.find(b => b.year === state.year && !b.group)?.amount ?? "";
    budgetBox.innerHTML = `<form id="budgetForm" autocomplete="off" style="margin-top:12px">
      <div class="formrow"><label>Office budget for ${state.year} (PHP)<input name="amount" type="number" min="0" step="0.01" required value="${esc(current)}"></label></div>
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
        await setBudget({ year: state.year, amount: form.amount.value }, user);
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

function detail(sec, user, batch, again, amount) {
  const canManage = user.role === "payroll";
  const isDone = batch.location === DONE;
  const visited = new Set((Array.isArray(batch.history) ? batch.history : []).flatMap(item => [item.from, item.to]).filter(Boolean));
  visited.add(batch.location);
  const history = [...(Array.isArray(batch.history) ? batch.history : [])].reverse()
    .map(item => `<li><b>${item.from ? (item.to === DONE ? "Done" : "Moved") : "Created"}</b>${item.from ? ` <span>${esc(item.from)} &rarr; ${esc(item.to)}</span>` : ` <span>Started at ${esc(item.to)}</span>`}<small>${fmtWhen(item.at)} - ${esc(item.by)}</small></li>`).join("");
  sec.innerHTML = `<div class="tk-head"><div><h2>${esc(batch.group)} payroll</h2><p class="tk-sub">${esc(monthLabel(batch.month))} &middot; ${esc(cutoffLabel(batch.cutoff))}${isDone ? ' &middot; <span class="sb" data-s="Done">Done</span>' : ""}</p></div><button type="button" class="btn alt" id="payrollBack">&larr; Back</button></div>
    <div class="card"><h3>Total amount: ${esc(money(amount))}</h3>
      ${canManage && !isDone ? `<div class="dctl"><label>Change amount (PHP)<input id="payrollAmount" type="number" min="0" step="0.01" value="${esc(amount ?? "")}"></label>
        <button type="button" class="btn" id="payrollAmountSave">Save amount</button></div>` : ""}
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