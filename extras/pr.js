// extras/pr.js - Purchase requests and reimbursements: list, new PR / new reimbursement (Sir JC), photos and "where is it now" (Sir JC and Sir Zeus).
// Sir JC also sets the amount and charges it to a budget line.
// A reimbursement works exactly like a PR. The old "PR number" is now the AIP Code for both.
import { esc, fmtWhen, page } from "../core/ui.js";
import { OFFICES, DONE, MAX_PR_PHOTOS, TYPES, typeOf, typeWord, moneyOf, peso, prImgCache, canUpdatePR, createPR, updatePR, updateAmount, chargePR, unchargePR, deletePR, getPrPhotos, addPrPhoto, deletePrPhoto } from "../core/pr.js";
import { BUDGET_FUNDS } from "../core/budget.js";
import { compressImage, errText } from "../core/images.js";
import { takePhoto } from "../core/camera.js";

// form = "" (closed), "PR" or "Reimbursement" (the new-record form that is open)
const st = { tab: "active", kind: "all", open: null, form: "" };
const blur = () => { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); };   // lets the page refresh after saving
const thisYear = () => Number(new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" }).slice(0, 4));

function render(sec, ctx) {
  const again = () => render(sec, ctx);
  const pr = st.open ? ctx.prs.find(p => p.id === st.open) : null;
  if (pr) return detail(sec, ctx, pr, again);
  st.open = null;
  const { user, prs } = ctx, isJC = user.role === "menro";
  const base = prs.filter(p => st.kind === "all" || typeOf(p) === st.kind);
  const list = base.filter(p => st.tab === "active" ? p.office !== DONE : p.office === DONE);
  page(sec, "Purchase requests & reimbursements", isJC ? "Add a PR or a reimbursement here. Sir Zeus uploads the pages and updates where it is." : "Open one to add its pages and update where it is.",
    `${isJC ? '<div style="margin:-8px 0 16px;display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="btn" id="prNew">+ New PR</button><button type="button" class="btn alt" id="reNew">+ New reimbursement</button></div>' : ""}
    <div id="prFormBox"></div>
    <div class="chips"><button type="button" class="chip${st.tab === "active" ? " on" : ""}" data-tab="active">In progress<b>${base.filter(p => p.office !== DONE).length}</b></button>
      <button type="button" class="chip${st.tab === "done" ? " on" : ""}" data-tab="done">Completed<b>${base.filter(p => p.office === DONE).length}</b></button></div>
    <div class="row"><label style="max-width:240px">Show<select id="prKind"><option value="all"${st.kind === "all" ? " selected" : ""}>PRs and reimbursements</option>${TYPES.map(t => `<option value="${t}"${st.kind === t ? " selected" : ""}>${t === "PR" ? "PRs only" : "Reimbursements only"}</option>`).join("")}</select></label></div>
    <div class="card">${list.length ? `<div class="tablewrap"><table><thead><tr><th>Request</th><th>Type</th><th>AIP Code</th><th>Amount</th><th>Charged to</th><th>Where it is now</th><th>Last updated</th></tr></thead><tbody>` +
      list.map(p => `<tr class="click" data-pr="${esc(p.id)}"><td>${esc(p.title)}</td><td>${esc(typeOf(p))}</td><td>${esc(p.prNo) || "—"}</td><td>${esc(moneyOf(p))}</td><td>${p.charge ? esc(p.charge.lineName) : "—"}</td><td><span class="sb" data-s="pr">${esc(p.office)}</span></td><td>${fmtWhen(p.updatedAt)}</td></tr>`).join("") + `</tbody></table></div>` : '<p class="empty">Nothing here yet.</p>'}</div>`);
  const box = sec.querySelector("#prFormBox"), nb = sec.querySelector("#prNew"), rb = sec.querySelector("#reNew");
  const openForm = type => {
    st.form = type;
    const word = typeWord(type);
    box.innerHTML = `<div class="card"><h3>New ${type === "PR" ? "purchase request" : "reimbursement"}</h3><form id="prForm" autocomplete="off"><div class="formrow">
      <label>What is it for?<input name="title" maxlength="150" placeholder="${type === "PR" ? "e.g. Office Supplies" : "e.g. Travel expenses"}" required></label><label>AIP Code (optional)<input name="prNo" maxlength="60"></label>
      <label>Amount in PHP (optional)<input name="amount" type="number" min="0" step="0.01"></label></div>
      <div class="tp-actions" style="justify-content:flex-start"><button class="btn" type="submit">Create ${word}</button><button type="button" class="btn alt" id="prCancel">Cancel</button></div><p class="note" id="prMsg" role="status"></p></form></div>`;
    const f = box.querySelector("#prForm"), msg = box.querySelector("#prMsg");
    f.title.focus();
    box.querySelector("#prCancel").onclick = () => { st.form = ""; box.innerHTML = ""; };
    f.onsubmit = async e => {
      e.preventDefault(); const t = f.title.value.trim(); if (!t) { msg.textContent = "Please say what it is for."; return; }
      f.querySelector("button[type=submit]").disabled = true;
      try { st.open = await createPR({ title: t, prNo: f.prNo.value.trim(), type, amount: f.amount.value }, user); st.form = ""; st.tab = "active"; again(); }
      catch (err) { msg.textContent = errText(err); f.querySelector("button[type=submit]").disabled = false; }
    };
  };
  if (nb) nb.onclick = () => openForm("PR");
  if (rb) rb.onclick = () => openForm("Reimbursement");
  if (st.form) openForm(st.form);
  sec.onchange = e => { if (e.target.id === "prKind") { st.kind = e.target.value; again(); } };
  sec.onclick = e => {
    const t = e.target.closest("[data-tab]"); if (t) { st.tab = t.dataset.tab; return again(); }
    const r = e.target.closest("[data-pr]"); if (r) { st.open = r.dataset.pr; again(); window.scrollTo(0, 0); }
  };
}

function detail(sec, ctx, pr, again) {
  const { user } = ctx, can = canUpdatePR(user), isJC = user.role === "menro";
  const type = typeOf(pr), word = typeWord(type), ch = pr.charge || null;
  const visited = new Set((pr.history || []).flatMap(h => [h.from, h.to]).filter(Boolean)); visited.add(pr.office);
  const hist = [...(pr.history || [])].reverse().map(h => `<li><b>${esc(h.type)}</b>${h.from || h.to ? ` <span>${esc(h.from)} &rarr; ${esc(h.to)}</span>` : ""}${h.note ? `<p>${esc(h.note)}</p>` : ""}<small>${fmtWhen(h.at)} - ${esc(h.by)}</small></li>`).join("");

  // the budget lines Sir JC can charge this to: this year and next year, grouped by fund
  const lines = ctx.budgetLines || [], yr = thisYear();
  const years = [...new Set([yr + 1, yr, ch && ch.year].filter(Number.isFinite))].sort((a, b) => b - a);
  const lineOpts = years.flatMap(y => BUDGET_FUNDS.map(f => {
    const list = lines.filter(l => l.year === y && l.fund === f.id).sort((a, b) => String(a.name).localeCompare(String(b.name)));
    return list.length ? `<optgroup label="${esc(y + " - " + f.label)}">${list.map(l => `<option value="${esc(l.id)}"${ch && ch.lineId === l.id ? " selected" : ""}>${esc(l.name)} (left ${esc(peso((Number(l.amount) || 0) - (Number(l.used) || 0)))})</option>`).join("")}</optgroup>` : "";
  })).join("");
  const chargeForm = !isJC ? "" : !(Number(pr.amount) > 0)
    ? '<p class="note">Set the amount first, then you can charge it to a budget line.</p>'
    : !lineOpts ? '<p class="note">There are no budget lines yet. Set them up in Budget monitoring first.</p>'
    : `<div class="dctl"><label style="min-width:280px">Budget line<select id="prLine"><option value="">Choose a budget line...</option>${lineOpts}</select></label>
        <button type="button" class="btn" id="prCharge">${ch ? "Move charge" : "Charge"}</button>${ch ? '<button type="button" class="btn alt" id="prUncharge">Remove charge</button>' : ""}</div>`;

  sec.innerHTML = `<div class="tk-head"><div><h2>${esc(pr.title)}</h2><p class="tk-sub">${esc(type)} &middot; ${pr.prNo ? "AIP Code " + esc(pr.prNo) + " &middot; " : ""}Created by ${esc(pr.createdBy)}, ${fmtWhen(pr.createdAt)}</p></div><button type="button" class="btn alt" id="pBack">&larr; Back</button></div>
    <div class="card"><h3>Amount: ${esc(moneyOf(pr))}</h3>
      ${isJC ? `<div class="dctl"><label>Amount in PHP<input id="prAmt" type="number" min="0" step="0.01" value="${esc(pr.amount ?? "")}"></label><button type="button" class="btn" id="prAmtSave">Save amount</button></div>` : ""}
      <p class="note" id="prAmsg" role="status"></p></div>
    <div class="card"><h3>Charged to budget: ${ch ? esc(ch.lineName) : "not charged yet"}</h3>
      ${ch ? `<p class="note" style="margin:0 0 8px">${esc(ch.year)} &middot; ${esc(ch.fundLabel)} &middot; ${esc(moneyOf(pr))} is counted in the Used amount of this line.</p>` : ""}
      ${chargeForm}
      <p class="note" id="prCmsg" role="status"></p></div>
    <div class="card"><h3>Where it is now: ${esc(pr.office)}</h3>
      <div class="trk">${OFFICES.map(o => `<span class="${o === pr.office ? "c" : visited.has(o) ? "v" : ""}">${esc(o)}</span>`).join("")}</div>
      ${can ? `<div class="dctl"><label>Move to<select id="prOffice">${OFFICES.map(o => `<option${o === pr.office ? " selected" : ""}>${esc(o)}</option>`).join("")}</select></label>
        <label style="flex:1;min-width:220px">Note (optional)<input id="prNote" maxlength="300" placeholder="e.g. Received by the Budget Office"></label>
        <button type="button" class="btn" id="prUpdate">Update</button></div>` : ""}
      <p class="note" id="prMsg" role="status"></p></div>
    <div class="card"><h3>Pages of the ${word}</h3><div id="prBox" class="gal"><p class="empty">Loading pages...</p></div>
      ${can ? `<div class="dctl"><label>Add pages (up to ${MAX_PR_PHOTOS})<input type="file" id="prFile" accept="image/*" multiple></label><button type="button" class="btn alt" id="prCam">Take a photo</button></div>` : ""}
      <p class="note" id="prImsg" role="status"></p></div>
    <div class="card"><h3>History</h3><ul class="hist">${hist}</ul>${isJC ? `<div style="margin-top:14px"><button type="button" class="btn alt lw-danger" id="prDel">Delete this ${word}</button></div>` : ""}</div>`;
  const q = s => sec.querySelector(s), msg = q("#prMsg"), imsg = q("#prImsg"), box = q("#prBox");
  q("#pBack").onclick = () => { st.open = null; again(); };
  if (q("#prAmtSave")) q("#prAmtSave").onclick = async () => {
    const amsg = q("#prAmsg"), btn = q("#prAmtSave");
    blur(); btn.disabled = true; amsg.textContent = "";
    try { await updateAmount(pr, q("#prAmt").value, user); } catch (err) { amsg.textContent = errText(err); btn.disabled = false; }
  };
  if (q("#prCharge")) q("#prCharge").onclick = async () => {
    const cmsg = q("#prCmsg"), btn = q("#prCharge"), line = lines.find(l => l.id === q("#prLine").value);
    if (!line) { cmsg.textContent = "Choose a budget line."; return; }
    btn.disabled = true; cmsg.textContent = "";
    try { await chargePR(pr, line, user); } catch (err) { cmsg.textContent = errText(err); btn.disabled = false; }
  };
  if (q("#prUncharge")) q("#prUncharge").onclick = async () => {
    if (!confirm("Remove this charge? The amount comes out of the budget line's Used.")) return;
    const cmsg = q("#prCmsg"), btn = q("#prUncharge");
    btn.disabled = true; cmsg.textContent = "";
    try { await unchargePR(pr, user); } catch (err) { cmsg.textContent = errText(err); btn.disabled = false; }
  };
  if (q("#prUpdate")) q("#prUpdate").onclick = async () => {
    const to = q("#prOffice").value, note = q("#prNote").value.trim();
    if (to === pr.office && !note) { msg.textContent = "Choose another office, or type a note."; return; }
    blur(); q("#prUpdate").disabled = true;
    try { await updatePR(pr, to, note, user); } catch (err) { msg.textContent = errText(err); q("#prUpdate").disabled = false; }
  };
  if (q("#prDel")) q("#prDel").onclick = async () => {
    if (!confirm("Move this " + word + " to the trash?" + (ch ? " Its charge is removed from the budget line." : "") + " You can restore it from the Trash for 30 days.")) return;    try { await deletePR(pr, user); st.open = null; again(); } catch (err) { msg.textContent = errText(err); }
  };
  const show = list => {
    if (!box.isConnected) return;
    box.innerHTML = list.length ? list.map(p => `<figure class="gi"><img class="dimg" src="${p.data}" alt="Page ${p.n}" title="Click to enlarge"><small>Page ${p.n}</small>${isJC ? `<button type="button" class="tk-act" data-del="${p.n}">Remove</button>` : ""}</figure>`).join("") + `<p class="note" style="width:100%">${list.length} of ${MAX_PR_PHOTOS} pages</p>` : '<p class="empty">No pages uploaded yet.</p>';
  };
  if (prImgCache.has(pr.id)) show(prImgCache.get(pr.id));
  else getPrPhotos(pr.id).then(l => { prImgCache.set(pr.id, l); show(l); }).catch(() => { if (box.isConnected) box.innerHTML = '<p class="empty">Could not load the pages.</p>'; });
  box.onclick = async e => {
    const img = e.target.closest("img");
    if (img) { const lb = document.createElement("div"); lb.className = "lbox"; lb.innerHTML = `<img src="${img.src}" alt="">`; lb.onclick = () => lb.remove(); document.body.appendChild(lb); return; }
    const d = e.target.closest("[data-del]");
    if (d && confirm("Remove this page?")) { try { await deletePrPhoto(pr.id, +d.dataset.del, user); show(prImgCache.get(pr.id) || []); } catch (err) { imsg.textContent = errText(err); } }
  };
  async function addAll(files) {
    imsg.textContent = "Saving...";
    try {
      if (!prImgCache.has(pr.id)) prImgCache.set(pr.id, await getPrPhotos(pr.id));
      for (const f of files) {
        if ((prImgCache.get(pr.id) || []).length >= MAX_PR_PHOTOS) { imsg.textContent = "A " + word + " can have up to " + MAX_PR_PHOTOS + " pages."; break; }
        await addPrPhoto(pr.id, await compressImage(f), user);
      }
      show(prImgCache.get(pr.id) || []); if (imsg.textContent === "Saving...") imsg.textContent = "Saved.";
    } catch (err) { imsg.textContent = errText(err); }
  }
  if (q("#prFile")) q("#prFile").onchange = e => { const l = [...e.target.files]; e.target.value = ""; if (l.length) addAll(l); };
  if (q("#prCam")) q("#prCam").onclick = async () => { try { const b = await takePhoto(); if (b) addAll([b]); } catch (err) { imsg.textContent = errText(err); } };
}

// Do not redraw while someone is typing a note or an amount, choosing a budget line, or filling the new PR / reimbursement form.
export const prPage = { id: "pr", label: "PRs & reimbursements", render, hold: () => !!st.form || (document.activeElement && ["prNote", "prAmt", "prLine"].includes(document.activeElement.id)) };