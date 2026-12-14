// core/detail.js - one letter on screen: details, the controls THIS role may use, and the history.
import { esc, badge, fmtWhen } from "./ui.js";
import { takePhoto } from "./camera.js";
import { imageCache, MAX_PHOTOS, compressImage, getLetterImages, addLetterImage, deleteLetterImage, errText } from "./images.js";
import { STATUSES, PEOPLE, canSetStatus, permit, isForwarded, setStatus, assign, forward, returnToJean, deleteLetter } from "./letters.js";

export function renderDetail(sec, l, user, close) {
  const fwd = isForwarded(l), archived = l.status === "Archive";
  // Archive is never in the dropdown. Jean uses the "Authorize Archive" button when a letter is Done.
  const stOpts = [...new Set([l.status, ...STATUSES.filter(s => s !== "Archive" && canSetStatus(user.role, l.status, s))])];
  const showAssign = user.role !== "approval" && permit("assign", user.role) && (!archived || user.role === "menro");
  const holder = l.holder || "Unassigned";
  const holders = ["Unassigned", ...PEOPLE]; if (!holders.includes(holder)) holders.push(holder);
  const sel = (id, list, cur) => `<select id="${id}">${list.map(x => `<option${x === cur ? " selected" : ""}>${esc(x)}</option>`).join("")}</select>`;
  const r = (k, v) => `<div><dt>${k}</dt><dd>${v || "—"}</dd></div>`;

  const canAttach = user.role === "receiving" || user.role === "menro";
  const ctl = [];
  if (stOpts.length > 1) ctl.push(`<label>Status${sel("dSt", stOpts, l.status)}</label>`);
  if (showAssign) ctl.push(`<label>Assigned to${sel("dWho", holders, holder)}</label>`);
  if (permit("forward", user.role) && !fwd && !archived) ctl.push(`<button type="button" class="btn" id="dFwd">Forward to MENRO</button>`);
  if (permit("ret", user.role) && fwd && !archived) ctl.push(`<button type="button" class="btn alt" id="dRet">Return to Admin</button>`);
  if (l.status === "Done" && canSetStatus(user.role, l.status, "Archive")) ctl.push(`<button type="button" class="btn" id="dArc">Authorize Archive</button>`);
  if (permit("del", user.role)) ctl.push(`<button type="button" class="btn alt lw-danger" id="dDel">Delete letter</button>`);

  const hist = [...(l.history || [])].reverse().map(h =>
    `<li><b>${esc(h.type || "Update")}</b>${h.from || h.to ? ` <span>${esc(h.from)} &rarr; ${esc(h.to)}</span>` : ""}${h.note ? `<p>${esc(h.note)}</p>` : ""}<small>${fmtWhen(h.at)} - ${esc(h.by)}</small></li>`).join("")
    || '<li class="empty">No history yet.</li>';

  sec.innerHTML = `<div class="tk-head"><div><h2>${esc(l.subject)}</h2><p class="tk-sub">${badge(l.status)}${fwd && !archived ? ' <span class="tag">With MENRO</span>' : ""}</p></div>
      <button type="button" class="btn alt" id="dBack">&larr; Back</button></div>
    <div class="card"><dl class="tk-dl">
      ${r("Sender / Office", esc(l.from))}${r("Assignatory / Signatory", esc(l.signatory))}${r("Letter type", esc(l.type))}
      ${r("Date and time received", fmtWhen(l.receivedAt || l.received))}${r("Reference no.", esc(l.ref))}${user.role === "approval" ? "" : r("Assigned to", esc(holder))}
      ${r("Registered by", esc(l.createdBy))}${r("Last updated by", esc(l.updatedBy))}${r("Remarks", esc(l.remarks))}
    </dl>
    ${ctl.length ? `<div class="dctl">${ctl.join("")}</div>` : ""}<p class="note" id="dMsg" role="status"></p></div>
    <div class="card"><h3>Letter photos</h3><div id="dImgBox" class="gal"><p class="empty">Loading photos...</p></div>
      ${canAttach ? `<div class="dctl"><label>Add photos<input type="file" id="dFile" accept="image/*" multiple></label><button type="button" class="btn alt" id="dCam">Take a photo</button></div>` : ""}
      <p class="note" id="dImgMsg" role="status"></p></div>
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
  on("#dSt", "change", e => run(() => setStatus(l, e.target.value, user)));
  on("#dWho", "change", e => run(() => assign(l, e.target.value, user)));
  on("#dFwd", "click", () => confirm("Forward this letter to MENRO for final review?") && run(() => forward(l, user)));
  on("#dRet", "click", () => run(() => returnToJean(l, user)));
  on("#dArc", "click", () => confirm("Authorize this letter for the Archive? It moves to the Archive page.") && run(() => setStatus(l, "Archive", user)));
  on("#dDel", "click", () => confirm("Delete this letter?\n\n\"" + (l.subject || "(no subject)") + "\"\n\nIt will disappear from every list. It is only hidden, not erased, so it can be brought back later.") && run(async () => { await deleteLetter(l, user); close(); }));

  // ---- the photos ----
  const box = sec.querySelector("#dImgBox"), imsg = sec.querySelector("#dImgMsg"), key = String(l.id);
  const showList = list => {
    if (!box.isConnected) return;
    box.innerHTML = list.length
      ? list.map(p => `<figure class="gi"><img class="dimg" src="${p.data}" alt="Photo ${p.n} of the letter" title="Click to enlarge">${user.role === "menro" ? `<button type="button" class="tk-act" data-del="${p.n}">Remove</button>` : ""}</figure>`).join("") + `<p class="note" style="width:100%">${list.length} of ${MAX_PHOTOS} photos</p>`
      : '<p class="empty">No photos attached.</p>';
  };
  if (imageCache.has(key)) showList(imageCache.get(key));
  else getLetterImages(l.id).then(list => { imageCache.set(key, list); showList(list); }).catch(() => { if (box.isConnected) box.innerHTML = '<p class="empty">Could not load the photos.</p>'; });
  box.onclick = async e => {
    const img = e.target.closest("img");
    if (img) { const lb = document.createElement("div"); lb.className = "lbox"; lb.innerHTML = `<img src="${img.src}" alt="">`; lb.onclick = () => lb.remove(); document.body.appendChild(lb); return; }
    const del = e.target.closest("[data-del]");
    if (del && confirm("Remove this photo?")) {
      try { await deleteLetterImage(l.id, +del.dataset.del); showList(imageCache.get(key) || []); imsg.textContent = "Photo removed."; } catch (err) { imsg.textContent = errText(err); }
    }
  };
  async function addAll(list) {
    imsg.textContent = "Saving...";
    try {
      for (const b of list) {
        if ((imageCache.get(key) || []).length >= MAX_PHOTOS) { imsg.textContent = "A letter can have up to " + MAX_PHOTOS + " photos."; showList(imageCache.get(key)); return; }
        await addLetterImage(l.id, await compressImage(b), user);
      }
      showList(imageCache.get(key) || []); imsg.textContent = "Saved.";
    } catch (err) { imsg.textContent = errText(err); }
  }
  on("#dFile", "change", async e => {
    if (!imageCache.has(key)) imageCache.set(key, await getLetterImages(l.id));   // make sure we know the free spots
    const list = [...e.target.files]; e.target.value = ""; if (list.length) addAll(list);
  });
  on("#dCam", "click", async () => {
    try {
      if (!imageCache.has(key)) imageCache.set(key, await getLetterImages(l.id));
      const b = await takePhoto(); if (b) addAll([b]);
    } catch (err) { imsg.textContent = errText(err); }
  });
}