// extras/budget.js - yearly budget per line (budget, used, remaining). The "used" amount is typed straight into the table.
// Sir JC can change everything on a line. Zeus can only change the used amount.
import { esc, page } from "../core/ui.js";
import { errText } from "../core/images.js";
import {
  BUDGET_FUNDS, budgetSummary, seedLines, saveLine, updateLine, deleteLine,
  canSetBudget, canSetUsed
} from "../core/budget.js";

const state = { year: null, lineForm: false, editLine: null };

const peso = n => new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" }).format(n);
const money = n => (n === null || n === undefined || n === "") ? "-" : peso(Number(n));
const remainingCell = n => (n === null || n === undefined) ? "-" : n < 0
  ? `<b style="color:#b3453a">${esc(peso(n))}</b> <small>over budget</small>`
  : `<b>${esc(peso(n))}</b>`;
const thisYear = () => Number(new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" }).slice(0, 4));
const val = (form, name) => form.elements.namedItem(name).value;

// one fund table. The General fund gets its own "Account code" column; the Development Fund keeps the code under the name.
function fundCard(section, { canEdit, isJC, editId }) {
  const withCode = section.fund === "general";
  const head = `<tr><th>Budget line</th>${withCode ? "<th>Account code</th>" : ""}<th>Budget</th><th>Used</th><th>Remaining</th>${canEdit ? "<th></th>" : ""}</tr>`;

  const rows = section.rows.map(r => {
    const l = r.line;
    if (l.id === editId) {
      // this row is being edited: Sir JC gets every box, Zeus only the Used box
      const nameCell = isJC ? `<input type="text" data-f="name" maxlength="200" required value="${esc(l.name)}" style="width:100%">` : esc(l.name);
      const codeInput = isJC ? `<input type="text" data-f="code" maxlength="60" value="${esc(l.code || "")}" style="width:100%">` : esc(l.code || "");
      const budgetCell = isJC ? `<input type="number" data-f="amount" min="0" step="0.01" required value="${esc(l.amount ?? "")}" style="width:100%">` : esc(money(l.amount));
      return `<tr data-row="${esc(l.id)}">
        <td>${nameCell}${withCode ? "" : (isJC ? `<br>${codeInput}` : (l.code ? `<br><small class="note">${esc(l.code)}</small>` : ""))}</td>
        ${withCode ? `<td>${codeInput}</td>` : ""}
        <td>${budgetCell}</td>
        <td><input type="number" data-f="used" min="0" step="0.01" value="${esc(Number(l.used) || 0)}" style="width:100%"></td>
        <td></td>
        <td><button type="button" class="btn" data-saveline="${esc(l.id)}">Save</button> <button type="button" class="btn alt" data-cancelline>Cancel</button>${isJC ? ` <button type="button" class="btn alt" data-delline="${esc(l.id)}">Delete</button>` : ""}</td></tr>`;
    }
    return `<tr><td>${esc(l.name)}${!withCode && l.code ? `<br><small class="note">${esc(l.code)}</small>` : ""}</td>
      ${withCode ? `<td>${esc(l.code || "-")}</td>` : ""}
      <td>${esc(money(l.amount))}</td><td>${esc(money(r.used))}</td><td>${remainingCell(r.remaining)}</td>
      ${canEdit ? `<td><button type="button" class="btn alt" data-editline="${esc(l.id)}">Edit</button></td>` : ""}</tr>`;
  }).join("");

  const foot = `<tr><td colspan="${withCode ? 2 : 1}"><b>Total</b></td><td><b>${esc(money(section.budget))}</b></td><td><b>${esc(money(section.used))}</b></td><td>${remainingCell(section.remaining)}</td>${canEdit ? "<td></td>" : ""}</tr>`;
  return `<div class="card"><h3>${esc(section.label)}</h3>` + (section.rows.length
    ? `<div class="tablewrap"><table><thead>${head}</thead><tbody>${rows}${foot}</tbody></table></div>`
    : `<p class="empty">No budget lines in this fund yet.</p>`) + `</div>`;
}

function lineFormHtml(year) {
  return `<div class="card"><h3>New budget line for ${year}</h3><form id="lineForm" autocomplete="off">
    <div class="formrow">
      <label>Fund<select name="fund">${BUDGET_FUNDS.map(f => `<option value="${esc(f.id)}">${esc(f.label)}</option>`).join("")}</select></label>
      <label>Budget line<input name="name" type="text" maxlength="200" required></label>
      <label>Account code (optional)<input name="code" type="text" maxlength="60"></label>
      <label>Budget for ${year} (PHP)<input name="amount" type="number" min="0" step="0.01" required></label>
      <label>Used so far (PHP)<input name="used" type="number" min="0" step="0.01" placeholder="0"></label></div>
    <div class="tp-actions" style="justify-content:flex-start"><button class="btn" type="submit">Add budget line</button><button type="button" class="btn alt" id="lineCancel">Cancel</button></div>
    <p class="note" id="lineMsg" role="status"></p></form></div>`;
}

function render(sec, context) {
  const { user } = context;
  const lines = context.budgetLines || [];
  const isJC = canSetBudget(user), canEdit = canSetUsed(user);
  if (!isJC) state.lineForm = false;
  if (!canEdit) state.editLine = null;
  if (state.year === null) state.year = thisYear();
  const again = () => (context.redraw ? context.redraw() : render(sec, context));

  const year = state.year;
  const years = [...new Set([thisYear() + 1, thisYear(), year, ...lines.map(l => l.year)].filter(Number.isFinite))].sort((a, b) => b - a);
  const yearLines = lines.filter(l => l.year === year);
  const summary = budgetSummary(year, lines);
  const empty = !yearLines.length;
  if (state.editLine && !yearLines.some(l => l.id === state.editLine)) state.editLine = null;

  const emptyCard = `<div class="card"><h3>No budget lines for ${year} yet</h3>` + (isJC
    ? `<p class="note" style="margin:0 0 12px">You can copy the budget lines from the 2026 Excel file in one click, then change any amount. Or add your own lines one by one.</p>
       <button type="button" class="btn" id="budgetSeed">Set up ${year} budget lines</button> <span class="note" id="budgetSeedMsg" role="status"></span>`
    : `<p class="note" style="margin:0">Sir JC has not set up the budget lines for ${year} yet.</p>`) + `</div>`;

  page(sec, "Budget monitoring",
    "Budget per line for the year, how much has been used, and what is left. Press Edit on a line to type the amount used.",
    `<div class="row"><label style="max-width:160px">Year<select id="budgetYear">${years.map(y => `<option${y === year ? " selected" : ""}>${y}</option>`).join("")}</select></label></div>
     ${isJC ? `<div style="margin:0 0 16px"><button type="button" class="btn alt" id="lineNew">+ Add budget line</button></div>` : ""}
     ${isJC && state.lineForm ? lineFormHtml(year) : ""}
     ${empty ? emptyCard : `<div class="card"><h3>Whole MENRO budget for ${year}</h3>
        <div class="tablewrap"><table><thead><tr><th>Budget</th><th>Used</th><th>Remaining</th></tr></thead><tbody>
        <tr><td><b>${esc(money(summary.budget))}</b></td><td><b>${esc(money(summary.used))}</b></td><td>${remainingCell(summary.remaining)}</td></tr></tbody></table></div>
        <p class="note" style="margin:10px 0 0">Used = the total of the Used amounts typed on each budget line in ${year}.</p></div>
        <p class="note" id="budgetMsg" role="status" style="margin:0 0 8px"></p>
        ${summary.funds.map(f => fundCard(f, { canEdit, isJC, editId: state.editLine })).join("")}`}`);

  const q = s => sec.querySelector(s);
  const closeForms = () => { state.lineForm = false; state.editLine = null; };

  q("#budgetYear").onchange = e => { state.year = Number(e.target.value); closeForms(); again(); };
  if (q("#lineNew")) q("#lineNew").onclick = () => { closeForms(); state.lineForm = true; again(); };

  // copy the starting budget lines in
  if (q("#budgetSeed")) q("#budgetSeed").onclick = async () => {
    if (!confirm("Copy the budget lines from the 2026 Excel file into " + year + "? You can edit every amount afterwards.")) return;
    const button = q("#budgetSeed"), msg = q("#budgetSeedMsg");
    button.disabled = true;
    try { await seedLines(year, user); again(); }
    catch (error) { msg.textContent = errText(error); button.disabled = false; }
  };

  // add a new budget line (Sir JC)
  const lineForm = q("#lineForm");
  if (lineForm) {
    const msg = q("#lineMsg");
    lineForm.elements.namedItem("name").focus();
    q("#lineCancel").onclick = () => { closeForms(); again(); };
    lineForm.onsubmit = async event => {
      event.preventDefault();
      const submit = lineForm.querySelector('button[type="submit"]');
      submit.disabled = true;
      try {
        await saveLine({
          year, fund: val(lineForm, "fund"), name: val(lineForm, "name"), code: val(lineForm, "code"),
          amount: val(lineForm, "amount"), used: val(lineForm, "used")
        }, user);
        closeForms(); again();
      } catch (error) { msg.textContent = errText(error); submit.disabled = false; }
    };
  }

  // edit a row right inside the table
  const row = id => [...sec.querySelectorAll("tr[data-row]")].find(r => r.dataset.row === id);
  const box = (tr, f) => tr.querySelector(`[data-f="${f}"]`);
  const saveRow = async id => {
    const tr = row(id), line = yearLines.find(l => l.id === id), msg = q("#budgetMsg");
    if (!tr || !line) return;
    const button = tr.querySelector("[data-saveline]");
    button.disabled = true;
    try {
      await updateLine(line, {
        name: box(tr, "name") ? box(tr, "name").value : line.name,
        code: box(tr, "code") ? box(tr, "code").value : line.code,
        amount: box(tr, "amount") ? box(tr, "amount").value : line.amount,
        used: box(tr, "used").value
      }, user);
      closeForms(); again();
    } catch (error) { msg.textContent = errText(error); button.disabled = false; }
  };
  if (state.editLine) {
    const tr = row(state.editLine);
    if (tr) { const used = box(tr, "used"); used.focus(); used.select(); }
  }

  sec.onclick = async event => {
    const edit = event.target.closest("[data-editline]");
    if (edit) { closeForms(); state.editLine = edit.dataset.editline; again(); return; }
    if (event.target.closest("[data-cancelline]")) { closeForms(); again(); return; }
    const save = event.target.closest("[data-saveline]");
    if (save) { saveRow(save.dataset.saveline); return; }
    const del = event.target.closest("[data-delline]");
    if (del) {
      const line = yearLines.find(l => l.id === del.dataset.delline);
      if (!line || !confirm("Delete the budget line \"" + line.name + "\"?")) return;
      try { await deleteLine(line, user); closeForms(); again(); }
      catch (error) { q("#budgetMsg").textContent = errText(error); }
    }
  };
  sec.onkeydown = event => {              // Enter saves the row being edited
    if (event.key !== "Enter" || !state.editLine) return;
    if (event.target.tagName !== "INPUT" || !event.target.closest("tr[data-row]")) return;
    event.preventDefault();
    saveRow(state.editLine);
  };
}

export const budgetPage = { id: "budget", label: "Budget monitoring", render, hold: () => state.lineForm || !!state.editLine };