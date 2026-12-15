// extras/budget.js - yearly budget per line (budget, used, remaining) with a breakdown of what was used.
// Sir JC can change everything on a line. Zeus can only add or remove breakdown entries.
import { esc, page, fmtWhen } from "../core/ui.js";
import { errText } from "../core/images.js";
import {
  BUDGET_FUNDS, budgetSummary, seedLines, saveLine, updateLine, deleteLine, deleteBudgetYear,
  addUsedEntry, removeUsedEntry, entriesOf, canSetBudget, canSetUsed
} from "../core/budget.js";

const state = { year: null, lineForm: false, editLine: null, openLine: null };

const peso = n => new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" }).format(n);
const money = n => (n === null || n === undefined || n === "") ? "-" : peso(Number(n));
const remainingCell = n => (n === null || n === undefined) ? "-" : n < 0
  ? `<b style="color:#b3453a">${esc(peso(n))}</b> <small>over budget</small>`
  : `<b>${esc(peso(n))}</b>`;
const val = (form, name) => form.elements.namedItem(name).value;

// the breakdown box under a line
function breakdownRow(l, cols, canEdit) {
  const list = entriesOf(l);
  const listed = list.reduce((t, e) => t + (Number(e.amount) || 0), 0);
  const unlisted = Math.round(((Number(l.used) || 0) - listed) * 100) / 100;
  const rows = list.map(e => `<tr><td>${esc(e.name)}</td><td>${esc(money(e.amount))}</td><td><small class="note">${esc(fmtWhen(e.at))} - ${esc(e.by || "")}</small></td>${canEdit ? `<td>${e.prId ? '<small class="note">From a PR</small>' : `<button type="button" class="btn alt" data-bddel="${esc(e.id)}" data-line="${esc(l.id)}">Remove</button>`}</td>` : ""}</tr>`).join("")
    + (unlisted > 0 ? `<tr><td><i>Earlier amount (no name)</i></td><td>${esc(money(unlisted))}</td><td></td>${canEdit ? "<td></td>" : ""}</tr>` : "");
  return `<tr data-bdbox="${esc(l.id)}"><td colspan="${cols}" style="background:#f6f8f6">
    <b>Breakdown of used budget: ${esc(l.name)}</b>
    ${rows ? `<div class="tablewrap"><table><thead><tr><th>Name</th><th>Amount</th><th>Added</th>${canEdit ? "<th></th>" : ""}</tr></thead><tbody>${rows}
      <tr><td><b>Total used</b></td><td><b>${esc(money(l.used))}</b></td><td></td>${canEdit ? "<td></td>" : ""}</tr></tbody></table></div>` : `<p class="note">Nothing used yet.</p>`}
    ${canEdit ? `<div class="formrow" style="margin-top:10px">
      <label>Name<input type="text" data-bdname maxlength="120" placeholder="e.g. Printer ink"></label>
      <label>Amount (PHP)<input type="number" data-bdamt min="0" step="0.01"></label>
      <button type="button" class="btn" data-bdadd="${esc(l.id)}">Add</button></div>
      <p class="note" data-bdmsg role="status"></p>` : ""}
  </td></tr>`;
}

// one fund table
function fundCard(section, { canEdit, isJC, editId, openId }) {
  const withCode = section.fund === "general";
  const cols = 1 + (withCode ? 1 : 0) + 3 + (canEdit ? 1 : 0);
  const head = `<tr><th>Budget line</th>${withCode ? "<th>Account code</th>" : ""}<th>Budget</th><th>Used</th><th>Remaining</th>${canEdit ? "<th></th>" : ""}</tr>`;

  const rows = section.rows.map(r => {
    const l = r.line;
    if (l.id === editId && isJC) {
      const codeInput = `<input type="text" data-f="code" maxlength="60" value="${esc(l.code || "")}" style="width:100%">`;
      return `<tr data-row="${esc(l.id)}">
        <td><input type="text" data-f="name" maxlength="200" required value="${esc(l.name)}" style="width:100%">${withCode ? "" : `<br>${codeInput}`}</td>
        ${withCode ? `<td>${codeInput}</td>` : ""}
        <td><input type="number" data-f="amount" min="0" step="0.01" required value="${esc(l.amount ?? "")}" style="width:100%"></td>
        <td>${esc(money(r.used))}</td>
        <td></td>
        <td><button type="button" class="btn" data-saveline="${esc(l.id)}">Save</button> <button type="button" class="btn alt" data-cancelline>Cancel</button> <button type="button" class="btn alt" data-delline="${esc(l.id)}">Delete</button></td></tr>`;
    }
    const open = l.id === openId;
    return `<tr><td>${esc(l.name)}${!withCode && l.code ? `<br><small class="note">${esc(l.code)}</small>` : ""}</td>
      ${withCode ? `<td>${esc(l.code || "-")}</td>` : ""}
      <td>${esc(money(l.amount))}</td><td>${esc(money(r.used))}</td><td>${remainingCell(r.remaining)}</td>
      ${canEdit ? `<td><button type="button" class="btn alt" data-bd="${esc(l.id)}">${open ? "Hide" : "Breakdown"}</button>${isJC ? ` <button type="button" class="btn alt" data-editline="${esc(l.id)}">Edit</button>` : ""}</td>` : ""}</tr>`
      + (open ? breakdownRow(l, cols, canEdit) : "");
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
      <label>Budget for ${year} (PHP)<input name="amount" type="number" min="0" step="0.01" required></label></div>
    <div class="tp-actions" style="justify-content:flex-start"><button class="btn" type="submit">Add budget line</button><button type="button" class="btn alt" id="lineCancel">Cancel</button></div>
    <p class="note" id="lineMsg" role="status"></p></form></div>`;
}

function render(sec, context) {
  const { user } = context;
  const lines = context.budgetLines || [];
  const isJC = canSetBudget(user), canEdit = canSetUsed(user);
  if (!isJC) { state.lineForm = false; state.editLine = null; }
  if (state.year === null) state.year = 2027;
  const again = () => (context.redraw ? context.redraw() : render(sec, context));

  const year = state.year;
  const years = [...new Set([...Array.from({ length: 9 }, (_, i) => 2027 + i), year, ...lines.map(l => l.year)].filter(y => Number.isFinite(y) && y >= 2027))].sort((a, b) => b - a);
  const yearLines = lines.filter(l => l.year === year);
  const summary = budgetSummary(year, lines);
  const empty = !yearLines.length;
  if (state.editLine && !yearLines.some(l => l.id === state.editLine)) state.editLine = null;
  if (state.openLine && !yearLines.some(l => l.id === state.openLine)) state.openLine = null;

  const emptyCard = `<div class="card"><h3>No budget lines for ${year} yet</h3>` + (isJC
    ? `<p class="note" style="margin:0 0 12px">You can copy the standard budget lines in one click, then change any amount. Or add your own lines one by one.</p>
       <button type="button" class="btn" id="budgetSeed">Set up ${year} budget lines</button> <span class="note" id="budgetSeedMsg" role="status"></span>`
    : `<p class="note" style="margin:0">Sir JC has not set up the budget lines for ${year} yet.</p>`) + `</div>`;

  page(sec, "Budget monitoring",
    "Budget per line for the year, how much has been used, and what is left. Press Breakdown on a line to add what was used (name and amount).",
    `<div data-bdroot><div class="row"><label style="max-width:160px">Year<select id="budgetYear">${years.map(y => `<option${y === year ? " selected" : ""}>${y}</option>`).join("")}</select></label></div>
     ${isJC ? `<div style="margin:0 0 16px"><button type="button" class="btn alt" id="lineNew">+ Add budget line</button> <button type="button" class="btn alt" id="budgetDelete2026">Delete 2026 budget data</button></div>` : ""}
     ${isJC && state.lineForm ? lineFormHtml(year) : ""}
     ${empty ? emptyCard : `<div class="card"><h3>Whole MENRO budget for ${year}</h3>
        <div class="tablewrap"><table><thead><tr><th>Budget</th><th>Used</th><th>Remaining</th></tr></thead><tbody>
        <tr><td><b>${esc(money(summary.budget))}</b></td><td><b>${esc(money(summary.used))}</b></td><td>${remainingCell(summary.remaining)}</td></tr></tbody></table></div>
        <p class="note" style="margin:10px 0 0">Used = the total of the breakdown entries on each budget line in ${year}.</p></div>
        <p class="note" id="budgetMsg" role="status" style="margin:0 0 8px"></p>
        ${summary.funds.map(f => fundCard(f, { canEdit, isJC, editId: state.editLine, openId: state.openLine })).join("")}`}</div>`);

  const q = s => sec.querySelector(s);
  const closeForms = () => { state.lineForm = false; state.editLine = null; };

  q("#budgetYear").onchange = e => { state.year = Number(e.target.value); closeForms(); state.openLine = null; again(); };
  if (q("#lineNew")) q("#lineNew").onclick = () => { closeForms(); state.lineForm = true; again(); };
  if (q("#budgetDelete2026")) q("#budgetDelete2026").onclick = async () => {
    if (!confirm("Permanently delete all 2026 budget lines and 2026 budget expense records? This cannot be undone.")) return;
    const button = q("#budgetDelete2026"), msg = q("#budgetMsg");
    button.disabled = true;
    try {
      const count = await deleteBudgetYear(2026, user);
      if (state.year === 2026) state.year = 2027;
      if (msg) msg.textContent = "Deleted " + count + " 2026 budget record" + (count === 1 ? "" : "s") + ".";
      again();
    } catch (error) {
      if (msg) msg.textContent = errText(error);
      button.disabled = false;
    }
  };

  if (q("#budgetSeed")) q("#budgetSeed").onclick = async () => {
    if (!confirm("Copy the standard budget lines into " + year + "? You can edit every amount afterwards.")) return;
    const button = q("#budgetSeed"), msg = q("#budgetSeedMsg");
    button.disabled = true;
    try { await seedLines(year, user); again(); }
    catch (error) { msg.textContent = errText(error); button.disabled = false; }
  };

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
        await saveLine({ year, fund: val(lineForm, "fund"), name: val(lineForm, "name"), code: val(lineForm, "code"), amount: val(lineForm, "amount"), used: "" }, user);
        closeForms(); again();
      } catch (error) { msg.textContent = errText(error); submit.disabled = false; }
    };
  }

  const row = id => [...sec.querySelectorAll("tr[data-row]")].find(r => r.dataset.row === id);
  const box = (tr, f) => tr.querySelector(`[data-f="${f}"]`);
  const saveRow = async id => {
    const tr = row(id), line = yearLines.find(l => l.id === id), msg = q("#budgetMsg");
    if (!tr || !line) return;
    const button = tr.querySelector("[data-saveline]");
    button.disabled = true;
    try {
      await updateLine(line, { name: box(tr, "name").value, code: box(tr, "code").value, amount: box(tr, "amount").value }, user);
      closeForms(); again();
    } catch (error) { msg.textContent = errText(error); button.disabled = false; }
  };
  if (state.editLine) { const tr = row(state.editLine); if (tr) box(tr, "amount").focus(); }

  // add one entry to a line's breakdown
  const bdBox = id => [...sec.querySelectorAll("tr[data-bdbox]")].find(r => r.dataset.bdbox === id);
  const addEntry = async id => {
    const wrap = bdBox(id), line = yearLines.find(l => l.id === id);
    if (!wrap || !line) return;
    const msg = wrap.querySelector("[data-bdmsg]"), btn = wrap.querySelector("[data-bdadd]");
    btn.disabled = true; msg.textContent = "";
    try {
      await addUsedEntry(line, { name: wrap.querySelector("[data-bdname]").value, amount: wrap.querySelector("[data-bdamt]").value }, user);
      again();
    } catch (error) { msg.textContent = errText(error); btn.disabled = false; }
  };

  sec.onclick = async event => {
    const bd = event.target.closest("[data-bd]");
    if (bd) { state.openLine = state.openLine === bd.dataset.bd ? null : bd.dataset.bd; again(); return; }
    const add = event.target.closest("[data-bdadd]");
    if (add) { addEntry(add.dataset.bdadd); return; }
    const rm = event.target.closest("[data-bddel]");
    if (rm) {
      const line = yearLines.find(l => l.id === rm.dataset.line);
      if (!line || !confirm("Remove this entry?")) return;
      try { await removeUsedEntry(line, rm.dataset.bddel, user); again(); }
      catch (error) { q("#budgetMsg").textContent = errText(error); }
      return;
    }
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
  sec.onkeydown = event => {
    if (event.key !== "Enter" || event.target.tagName !== "INPUT") return;
    const bdb = event.target.closest("tr[data-bdbox]");
    if (bdb) { event.preventDefault(); addEntry(bdb.dataset.bdbox); return; }
    if (state.editLine && event.target.closest("tr[data-row]")) { event.preventDefault(); saveRow(state.editLine); }
  };
}

// do not redraw while someone is typing in the breakdown box or editing a row
export const budgetPage = { id: "budget", label: "Budget monitoring", render,
  hold: () => state.lineForm || !!state.editLine || !!(document.activeElement && document.activeElement.closest && document.activeElement.closest("[data-bdbox]")) };