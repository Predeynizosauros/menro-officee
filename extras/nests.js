// extras/nests.js - Nest monitoring page for Jayson and Sir JC: list with countdowns, new nest, details, photos.
import { esc, fmtWhen, page } from "../core/ui.js";
import { DEFAULT_DAYS, nestPhotos, nestInfo, fmtDay, todayPH, canEditNest, createNest, updateNest, deleteNest } from "../core/nests.js";
import { compressImage, errText } from "../core/images.js";
import { takePhoto } from "../core/camera.js";
import { startReport, openReport } from "./report.js";

const st = { tab: "active", open: null, form: false };
const bar = i => `<div class="track"><i class="${i.phase === "Overdue" || i.phase === "Due today" ? "red" : i.phase === "Hatching soon" ? "hot" : ""}" style="width:${i.pct}%"></i></div>`;

function fields(n) {
  const v = k => esc(n && n[k] != null ? n[k] : "");
  return `<div class="formrow"><label>Nest number or name<input name="name" maxlength="80" value="${v("name")}" required></label><label>Location (barangay or area)<input name="location" maxlength="150" value="${v("location")}" required></label></div>
    <div class="formrow"><label>Date reported<input name="reportedOn" type="date" value="${n ? v("reportedOn") : todayPH()}" required></label><label>Days until hatching<input name="days" type="number" min="1" max="400" value="${n ? v("days") : DEFAULT_DAYS}" required></label></div>
    <div class="formrow"><label>Number of eggs (optional)<input name="eggs" type="number" min="0" value="${v("eggs")}"></label><label>Notes (optional)<input name="notes" maxlength="300" value="${v("notes")}"></label></div>`;
}
const read = f => ({ name: f.name.value.trim(), location: f.location.value.trim(), reportedOn: f.reportedOn.value, days: parseInt(f.days.value, 10) || DEFAULT_DAYS,
  eggs: f.eggs.value === "" ? "" : parseInt(f.eggs.value, 10), notes: f.notes.value.trim() });

function render(sec, ctx) {
  const again = () => render(sec, ctx);
  const n = st.open ? ctx.nests.find(x => x.id === st.open) : null;
  if (n) return detail(sec, ctx, n, again);
  st.open = null;
  const { user } = ctx, can = canEditNest(user);
  const all = ctx.nests.map(x => ({ x, i: nestInfo(x) }));
  const list = all.filter(r => st.tab === "active" ? r.i.active : !r.i.active).sort((a, b) => st.tab === "active" ? a.i.left - b.i.left : String(b.x.updatedAt).localeCompare(String(a.x.updatedAt)));
  const soon = all.filter(r => r.i.active && r.i.left <= 7).length;
  page(sec, "Nest monitoring", "Reported nests and how many days are left until hatching. Soonest first.",
    `${can ? '<div style="margin:-8px 0 16px"><button type="button" class="btn" id="nNew">+ New nest</button></div>' : ""}<div id="nFormBox"></div>
    <div class="chips"><button type="button" class="chip${st.tab === "active" ? " on" : ""}" data-tab="active">Incubating<b>${all.filter(r => r.i.active).length}</b></button>
      <button type="button" class="chip${st.tab === "done" ? " on" : ""}" data-tab="done">Finished<b>${all.filter(r => !r.i.active).length}</b></button>${soon ? `<span class="tag late" style="align-self:center">${soon} hatching within 7 days</span>` : ""}</div>
    ${list.length ? `<div class="lt-grid">` + list.map(({ x, i }) => `<article class="lcard" data-n="${esc(x.id)}" data-s="${esc(i.phase)}" tabindex="0">
        <div class="lc-top"><span class="sb" data-s="${esc(i.phase)}">${esc(i.phase)}</span></div><h3 class="lc-title">${esc(x.name)}</h3>
        <dl class="lc-meta"><div><dt>Location</dt><dd>${esc(x.location)}</dd></div><div><dt>Expected hatch</dt><dd>${fmtDay(i.hatch)}</dd></div></dl>
        ${i.active ? bar(i) : ""}<div class="nl">${i.active ? `Day ${i.day} of ${i.total} &middot; ` : ""}<b>${esc(i.label)}</b></div></article>`).join("") + `</div>` : '<p class="empty">No nests here yet.</p>'}`);
  const box = sec.querySelector("#nFormBox"), nb = sec.querySelector("#nNew");
  const openForm = () => {
    st.form = true;
    box.innerHTML = `<div class="card"><h3>New nest</h3><form id="nForm" autocomplete="off">${fields(null)}<div class="tp-actions" style="justify-content:flex-start"><button class="btn" type="submit">Save nest</button><button type="button" class="btn alt" id="nCancel">Cancel</button></div><p class="note" id="nMsg" role="status"></p></form></div>`;
    const f = box.querySelector("#nForm"), msg = box.querySelector("#nMsg");
    f.name.focus();
    box.querySelector("#nCancel").onclick = () => { st.form = false; box.innerHTML = ""; };
    f.onsubmit = async e => {
      e.preventDefault(); const v = read(f);
      if (!v.name || !v.location || !v.reportedOn) { msg.textContent = "Please fill in the name, location and date reported."; return; }
      f.querySelector("button[type=submit]").disabled = true;
      try { st.open = await createNest(v, user); st.form = false; st.tab = "active"; again(); }
      catch (err) { msg.textContent = errText(err); f.querySelector("button[type=submit]").disabled = false; }
    };
  };
  if (nb) nb.onclick = openForm;
  if (st.form) openForm();
  sec.onclick = e => {
    const t = e.target.closest("[data-tab]"); if (t) { st.tab = t.dataset.tab; return again(); }
    const c = e.target.closest("[data-n]"); if (c) { st.open = c.dataset.n; again(); window.scrollTo(0, 0); }
  };
  sec.onkeydown = e => { if ((e.key === "Enter" || e.key === " ") && e.target.dataset.n) { e.preventDefault(); st.open = e.target.dataset.n; again(); } };
}

function detail(sec, ctx, n, again) {
  const { user } = ctx, can = canEditNest(user), i = nestInfo(n), isJC = user.role === "menro";
  const reports = (ctx.documents || []).filter(x => x.kind === "report" && x.data && x.data.nestId === n.id);
  const hist = [...(n.history || [])].reverse().map(h => `<li><b>${esc(h.type)}</b>${h.from || h.to ? ` <span>${esc(h.from)} &rarr; ${esc(h.to)}</span>` : ""}${h.note ? `<p>${esc(h.note)}</p>` : ""}<small>${fmtWhen(h.at)} - ${esc(h.by)}</small></li>`).join("");
  sec.innerHTML = `<div class="tk-head"><div><h2>${esc(n.name)}</h2><p class="tk-sub">${esc(n.location)} &middot; reported ${fmtDay(n.reportedOn)}</p></div><button type="button" class="btn alt" id="dBack">&larr; Back</button></div>
    <div class="card"><div class="lc-top"><span class="sb" data-s="${esc(i.phase)}">${esc(i.phase)}</span></div>
      <p class="big">${i.active ? `${esc(i.label)}` : esc(i.label)}</p>${i.active ? bar(i) + `<p class="note">Day ${i.day} of ${i.total} &middot; expected to hatch on ${fmtDay(i.hatch)}</p>` : ""}
      ${n.hatchedCount !== undefined && n.hatchedCount !== "" && n.status === "Hatched" ? `<p class="note">${esc(n.hatchedCount)} hatchlings</p>` : ""}</div>
    ${can ? `<div class="card"><h3>Details</h3><form id="eForm" autocomplete="off">${fields(n)}<div class="tp-actions" style="justify-content:flex-start"><button class="btn" type="submit">Save changes</button></div></form></div>
      <div class="card"><h3>Result</h3>${i.active ? `<div class="dctl"><label>Date hatched<input type="date" id="hDate" value="${todayPH()}"></label><label>Number of hatchlings (optional)<input type="number" id="hCount" min="0"></label><button type="button" class="btn" id="hGo">Mark as hatched</button></div>
        <div class="dctl"><label style="flex:1;min-width:220px">Note (optional)<input id="xNote" maxlength="300"></label><button type="button" class="btn alt" id="xGo">Did not hatch</button></div>` : '<button type="button" class="btn alt" id="rGo">Reopen (back to incubating)</button>'}</div>` : ""}
    ${n.status === "Hatched" || reports.length ? `<div class="card"><h3>Activity report</h3>${reports.length ? reports.map(r => `<div class="arow"><span class="an">${esc(r.title)} <small>${fmtWhen(r.updatedAt)}</small></span><button type="button" class="tk-act" data-rep="${esc(r.id)}">Open</button></div>`).join("") : '<p class="note" style="margin:0 0 10px">The nest has hatched. Make the activity report for the release from here. The number, place and date are filled in for you.</p>'}
      ${n.status === "Hatched" && can ? '<div style="margin-top:12px"><button type="button" class="btn" id="nRep">Create activity report</button></div>' : ""}</div>` : ""}
    <p class="note" id="nMsg" role="status"></p>
    <div class="card"><h3>Photos</h3><div id="nBox" class="gal"><p class="empty">Loading photos...</p></div>
      ${can ? `<div class="dctl"><label>Add photos (up to ${nestPhotos.max})<input type="file" id="nFile" accept="image/*" multiple></label><button type="button" class="btn alt" id="nCam">Take a photo</button></div>` : ""}<p class="note" id="nImsg" role="status"></p></div>
    <div class="card"><h3>History</h3><ul class="hist">${hist}</ul>${isJC ? '<div style="margin-top:14px"><button type="button" class="btn alt lw-danger" id="nDel">Delete this nest</button></div>' : ""}</div>`;
  const q = s => sec.querySelector(s), msg = q("#nMsg"), imsg = q("#nImsg"), box = q("#nBox");
  q("#dBack").onclick = () => { st.open = null; again(); };
  if (q("#nRep")) q("#nRep").onclick = () => { startReport(null, { count: n.hatchedCount === undefined ? "" : n.hatchedCount, location: n.location, date: n.hatchedOn || todayPH(), nestId: n.id }); ctx.go("report"); };
  sec.querySelectorAll("[data-rep]").forEach(b => { b.onclick = () => { const r = reports.find(x => x.id === b.dataset.rep); if (r) { openReport(r); ctx.go("report"); } }; });
  const go = async fn => { try { msg.textContent = ""; await fn(); } catch (err) { msg.textContent = errText(err); } };
  if (q("#eForm")) q("#eForm").onsubmit = e => {
    e.preventDefault(); const v = read(q("#eForm"));
    if (!v.name || !v.location || !v.reportedOn) { msg.textContent = "Please fill in the name, location and date reported."; return; }
    const changed = Object.keys(v).filter(k => String(v[k]) !== String(n[k] ?? ""));
    if (!changed.length) { msg.textContent = "Nothing was changed."; return; }
    go(() => updateNest(n, v, { type: "Edited", note: "Changed: " + changed.join(", ") }, user));
  };
  if (q("#hGo")) q("#hGo").onclick = () => go(() => { const c = q("#hCount").value; return updateNest(n, { status: "Hatched", hatchedOn: q("#hDate").value || todayPH(), hatchedCount: c === "" ? "" : parseInt(c, 10) }, { type: "Hatched", from: "Incubating", to: "Hatched", note: c === "" ? "" : c + " hatchlings" }, user); });
  if (q("#xGo")) q("#xGo").onclick = () => confirm("Mark this nest as did not hatch?") && go(() => updateNest(n, { status: "Did not hatch" }, { type: "Did not hatch", from: "Incubating", to: "Did not hatch", note: q("#xNote").value.trim() }, user));
  if (q("#rGo")) q("#rGo").onclick = () => go(() => updateNest(n, { status: "Incubating", hatchedOn: "", hatchedCount: "" }, { type: "Reopened", from: n.status, to: "Incubating" }, user));
  if (q("#nDel")) q("#nDel").onclick = () => confirm("Delete this nest and its photos? This cannot be undone.") && go(async () => { await deleteNest(n, user); st.open = null; again(); });

  const show = list => {
    if (!box.isConnected) return;
    box.innerHTML = list.length ? list.map(p => `<figure class="gi"><img class="dimg" src="${p.data}" alt="Nest photo ${p.n}" title="Click to enlarge">${isJC ? `<button type="button" class="tk-act" data-del="${p.n}">Remove</button>` : ""}</figure>`).join("") : '<p class="empty">No photos yet.</p>';
  };
  if (nestPhotos.cache.has(n.id)) show(nestPhotos.cache.get(n.id));
  else nestPhotos.get(n.id).then(l => { nestPhotos.cache.set(n.id, l); show(l); }).catch(() => { if (box.isConnected) box.innerHTML = '<p class="empty">Could not load the photos.</p>'; });
  box.onclick = async e => {
    const img = e.target.closest("img");
    if (img) { const lb = document.createElement("div"); lb.className = "lbox"; lb.innerHTML = `<img src="${img.src}" alt="">`; lb.onclick = () => lb.remove(); document.body.appendChild(lb); return; }
    const d = e.target.closest("[data-del]");
    if (d && confirm("Remove this photo?")) { try { await nestPhotos.remove(n.id, +d.dataset.del); show(nestPhotos.cache.get(n.id) || []); } catch (err) { imsg.textContent = errText(err); } }
  };
  async function addAll(files) {
    imsg.textContent = "Saving...";
    try {
      if (!nestPhotos.cache.has(n.id)) nestPhotos.cache.set(n.id, await nestPhotos.get(n.id));
      for (const f of files) {
        if ((nestPhotos.cache.get(n.id) || []).length >= nestPhotos.max) { imsg.textContent = "Up to " + nestPhotos.max + " photos."; break; }
        await nestPhotos.add(n.id, await compressImage(f), user);
      }
      show(nestPhotos.cache.get(n.id) || []); if (imsg.textContent === "Saving...") imsg.textContent = "Saved.";
    } catch (err) { imsg.textContent = errText(err); }
  }
  if (q("#nFile")) q("#nFile").onchange = e => { const l = [...e.target.files]; e.target.value = ""; if (l.length) addAll(l); };
  if (q("#nCam")) q("#nCam").onclick = async () => { try { const b = await takePhoto(); if (b) addAll([b]); } catch (err) { imsg.textContent = errText(err); } };
}

// Do not redraw while someone is typing in a form.
export const nestPage = { id: "nests", label: "Nest monitoring", render,
  hold: () => st.form || (st.open && document.activeElement && /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) };