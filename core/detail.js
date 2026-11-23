// core/detail.js - one letter on screen: details, the controls THIS role may use, and the history.
import { esc, badge, fmtWhen } from "./ui.js";
import { STATUSES, PEOPLE, canSetStatus, permit, isForwarded, setStatus, assign, forward, returnToJean } from "./letters.js";

export function renderDetail(sec, l, user, close) {
  const fwd = isForwarded(l), archived = l.status === "Archive";
  const stOpts = [...new Set([l.status, ...STATUSES.filter(s => canSetStatus(user.role, l.status, s))])];
  const showAssign = permit("assign", user.role) && (!archived || user.role === "menro");
  const holder = l.holder || "Unassigned";
  const holders = ["Unassigned", ...PEOPLE]; if (!holders.includes(holder)) holders.push(holder);
  const sel = (id, list, cur) => `<select id="${id}">${list.map(x => `<option${x === cur ? " selected" : ""}>${esc(x)}</option>`).join("")}</select>`;
  const r = (k, v) => `<div><dt>${k}</dt><dd>${v || "—"}</dd></div>`;

  const ctl = [];
  if (stOpts.length > 1) ctl.push(`<label>Status${sel("dSt", stOpts, l.status)}</label>`);
  if (showAssign) ctl.push(`<label>Assigned to${sel("dWho", holders, holder)}</label>`);
  if (permit("forward", user.role) && !fwd && !archived) ctl.push(`<button type="button" class="btn" id="dFwd">Forward to MENRO</button>`);
  if (permit("ret", user.role) && fwd && !archived) ctl.push(`<button type="button" class="btn alt" id="dRet">Return to Approval</button>`);
  if (user.role === "menro" && l.status === "Done") ctl.push(`<button type="button" class="btn" id="dArc">Authorize Archive</button>`);

  const hist = [...(l.history || [])].reverse().map(h =>
    `<li><b>${esc(h.type || "Update")}</b>${h.from || h.to ? ` <span>${esc(h.from)} &rarr; ${esc(h.to)}</span>` : ""}${h.note ? `<p>${esc(h.note)}</p>` : ""}<small>${fmtWhen(h.at)} - ${esc(h.by)}</small></li>`).join("")
    || '<li class="empty">No history yet.</li>';

  sec.innerHTML = `<div class="tk-head"><div><h2>${esc(l.subject)}</h2><p class="tk-sub">${badge(l.status)}${fwd && !archived ? ' <span class="tag">With MENRO</span>' : ""}</p></div>
      <button type="button" class="btn alt" id="dBack">&larr; Back</button></div>
    <div class="card"><dl class="tk-dl">
      ${r("Sender / Office", esc(l.from))}${r("Assignatory / Signatory", esc(l.signatory))}${r("Letter type", esc(l.type))}
      ${r("Date and time received", fmtWhen(l.receivedAt || l.received))}${r("Reference no.", esc(l.ref))}${r("Assigned to", esc(holder))}
      ${r("Registered by", esc(l.createdBy))}${r("Last updated by", esc(l.updatedBy))}${r("Remarks", esc(l.remarks))}
    </dl>
    ${ctl.length ? `<div class="dctl">${ctl.join("")}</div>` : ""}<p class="note" id="dMsg" role="status"></p></div>
    <div class="card"><h3>History</h3><ul class="hist">${hist}</ul></div>`;

  const msg = sec.querySelector("#dMsg");
  const lock = on => sec.querySelectorAll(".dctl select, .dctl button").forEach(x => { x.disabled = on; });
  const run = async fn => {
    lock(true); msg.textContent = "";
    try { await fn(); }                      // the live list redraws this page when the change lands
    catch (err) { msg.textContent = err.code === "permission-denied" ? "Your account is not allowed to do that." : "Could not save (" + (err.code || err.message) + ")."; lock(false); }
  };
  sec.querySelector("#dBack").onclick = close;
  const on = (id, ev, fn) => { const el = sec.querySelector(id); if (el) el.addEventListener(ev, fn); };
  on("#dSt", "change", e => {
    const to = e.target.value;
    if (to === "Archive" && !confirm("Authorize this letter for the Archive?")) { e.target.value = l.status; return; }
    run(() => setStatus(l, to, user));
  });
  on("#dWho", "change", e => run(() => assign(l, e.target.value, user)));
  on("#dFwd", "click", () => confirm("Forward this letter to MENRO for final review?") && run(() => forward(l, user)));
  on("#dRet", "click", () => run(() => returnToJean(l, user)));
  on("#dArc", "click", () => confirm("Authorize this letter for the Archive? It moves to the Archive page.") && run(() => setStatus(l, "Archive", user)));
}
