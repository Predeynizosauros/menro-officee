// extras/attendance.js - Attendance (daily marks), Workers (the list), and the Payroll summary. For Alan and Sir JC.
import { esc, fmtWhen, page } from "../core/ui.js";
import { SITES, STATUS, siteName, canUseAttendance, todayPH, addWorker, setWorker, getDay, saveDay, getRange } from "../core/attendance.js";
import { errText } from "../core/images.js";

const addDays = (s, n) => { const d = new Date(s + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const fmtD = s => new Date(s + "T00:00:00Z").toLocaleDateString("en-PH", { timeZone: "UTC", year: "numeric", month: "short", day: "numeric" });
const monthEnd = s => { const d = new Date(s.slice(0, 7) + "-01T00:00:00Z"); d.setUTCMonth(d.getUTCMonth() + 1); d.setUTCDate(0); return d.toISOString().slice(0, 10); };
const chipsHtml = (cur, counts) => `<div class="chips">${SITES.map(s => `<button type="button" class="chip${cur === s.k ? " on" : ""}" data-site="${s.k}">${s.name}<b>${counts[s.k] ?? 0}</b></button>`).join("")}</div>`;

// ---------------- Attendance (daily marks) ----------------
const E = { site: SITES[0].k, date: todayPH() };
function entry(sec, { user, workers }) {
  const can = canUseAttendance(user);
  let marks = {}, meta = null, dirty = false, token = 0;
  const counts = Object.fromEntries(SITES.map(s => [s.k, workers.filter(w => w.site === s.k && w.active !== false).length]));
  page(sec, "Attendance", "Mark who came to work. Pick the site and the day, then save.",
    `${chipsHtml(E.site, counts)}<div class="card"><div class="dctl" style="margin-top:0"><label>Date<input type="date" id="aDate" value="${E.date}"></label>
      <button type="button" class="btn alt" id="aToday">Today</button><button type="button" class="btn alt" id="aAll">Mark everyone Present</button></div>
      <p class="note" style="margin:0 0 10px">${STATUS.map(s => `<b>${s.c}</b> = ${s.t}`).join(" &nbsp;&middot;&nbsp; ")}</p>
      <div id="aList"><p class="empty">Loading...</p></div>
      <div class="tp-actions" style="justify-content:flex-start"><button type="button" class="btn" id="aSave">Save attendance</button></div><p class="note" id="aMsg" role="status"></p></div>`);
  const q = s => sec.querySelector(s), msg = q("#aMsg");
  const list = () => workers.filter(w => w.site === E.site && (w.active !== false || marks[w.id]));
  function draw() {
    const l = list();
    q("#aList").innerHTML = l.length ? l.map(w => `<div class="arow${w.active === false ? " off" : ""}"><span class="an">${esc(w.name)}${w.active === false ? " <small>(inactive)</small>" : ""}</span><div class="abtns">${STATUS.map(s => `<button type="button" class="ab${marks[w.id] === s.c ? " on" : ""}" data-w="${w.id}" data-s="${s.c}" title="${s.t}"${can ? "" : " disabled"}>${s.c}</button>`).join("")}</div></div>`).join("")
      + `<p class="note" style="margin-top:10px">${STATUS.map(s => s.c + ": " + l.filter(w => marks[w.id] === s.c).length).join(" &middot; ")} &middot; not marked: ${l.filter(w => !marks[w.id]).length}</p>`
      : `<p class="empty">No workers in ${esc(siteName(E.site))} yet. Add them on the Workers page.</p>`;
    msg.textContent = meta ? "Last saved by " + meta.updatedBy + ", " + fmtWhen(meta.updatedAt) + (dirty ? " (you have unsaved changes)" : "") : (dirty ? "You have unsaved changes." : "Not saved yet for this day.");
  }
  async function load() {
    const my = ++token; q("#aList").innerHTML = '<p class="empty">Loading...</p>';
    try { const d = await getDay(E.site, E.date); if (my !== token) return; marks = d ? { ...d.marks } : {}; meta = d; dirty = false; draw(); }
    catch (err) { if (my === token) q("#aList").innerHTML = `<p class="empty">Could not load (${esc(errText(err))}).</p>`; }
  }
  const leave = () => !dirty || confirm("You have unsaved marks. Discard them?");
  sec.onclick = e => {
    const s = e.target.closest("[data-site]"); if (s) { if (s.dataset.site !== E.site && leave()) { E.site = s.dataset.site; entrySwitch(); } return; }
    const b = e.target.closest(".ab"); if (b && can) { const w = b.dataset.w, c = b.dataset.s; if (marks[w] === c) delete marks[w]; else marks[w] = c; dirty = true; draw(); }
  };
  const entrySwitch = () => { sec.querySelectorAll("[data-site]").forEach(x => x.classList.toggle("on", x.dataset.site === E.site)); load(); };
  q("#aDate").onchange = e => { if (!e.target.value) return; if (leave()) { E.date = e.target.value; load(); } else e.target.value = E.date; };
  q("#aToday").onclick = () => { if (leave()) { E.date = todayPH(); q("#aDate").value = E.date; load(); } };
  q("#aAll").onclick = () => { if (!can) return; list().filter(w => w.active !== false).forEach(w => { marks[w.id] = "P"; }); dirty = true; draw(); };
  q("#aSave").onclick = async () => {
    if (!can) { msg.textContent = "Your account is not allowed to do that."; return; }
    q("#aSave").disabled = true; msg.textContent = "Saving...";
    try { await saveDay(E.site, E.date, marks, user); meta = { updatedBy: user.name, updatedAt: new Date().toISOString() }; dirty = false; draw(); msg.textContent = "Saved. " + msg.textContent; }
    catch (err) { msg.textContent = errText(err); }
    q("#aSave").disabled = false;
  };
  load();
}
export const attendancePage = { id: "att", label: "Attendance", static: true, render: entry };

// ---------------- Workers ----------------
function workersView(sec, { user, workers }) {
  const can = canUseAttendance(user);
  page(sec, "Workers", "The people at each site. A worker who leaves is made inactive, so their past attendance stays on record.",
    `${can ? `<div class="card"><h3>Add a worker</h3><form id="wForm" autocomplete="off"><div class="formrow"><label>Full name<input name="name" maxlength="100" required></label>
      <label>Site<select name="site">${SITES.map(s => `<option value="${s.k}">${s.name}</option>`).join("")}</select></label></div>
      <div class="tp-actions" style="justify-content:flex-start"><button class="btn" type="submit">Add worker</button></div><p class="note" id="wMsg" role="status"></p></form></div>` : ""}
    ${SITES.map(s => { const l = workers.filter(w => w.site === s.k); return `<div class="card"><h3>${s.name} (${l.filter(w => w.active !== false).length} active)</h3>${l.length ? l.map(w => `<div class="arow${w.active === false ? " off" : ""}"><span class="an">${esc(w.name)}${w.active === false ? " <small>(inactive)</small>" : ""}</span>${can ? `<span><button type="button" class="tk-act" data-ren="${w.id}">Rename</button> <button type="button" class="tk-act" data-tog="${w.id}">${w.active === false ? "Make active" : "Make inactive"}</button></span>` : ""}</div>`).join("") : '<p class="empty">No workers yet.</p>'}</div>`; }).join("")}`);
  const msg = sec.querySelector("#wMsg"), f = sec.querySelector("#wForm");
  if (f) f.onsubmit = async e => {
    e.preventDefault(); const name = f.name.value.trim(); if (!name) return;
    f.querySelector("button").disabled = true;
    try { await addWorker(name, f.site.value, user); f.name.value = ""; msg.textContent = "Added."; } catch (err) { msg.textContent = errText(err); }
    f.querySelector("button").disabled = false;
  };
  sec.onclick = async e => {
    const t = e.target.closest("[data-tog]"), r = e.target.closest("[data-ren]");
    try {
      if (t) { const w = workers.find(x => x.id === t.dataset.tog); await setWorker(w.id, { active: w.active === false }, user); }
      if (r) { const w = workers.find(x => x.id === r.dataset.ren), n = prompt("New name for this worker:", w.name); if (n && n.trim()) await setWorker(w.id, { name: n.trim() }, user); }
    } catch (err) { alert(errText(err)); }
  };
}
export const workersPage = { id: "workers", label: "Workers", render: workersView, hold: () => document.activeElement && document.activeElement.name === "name" };

// ---------------- Payroll summary ----------------
const P = { from: "", to: "", site: "all" };
function setHalf(which) {
  const t = todayPH(), m = t.slice(0, 7);
  if (which === "first") { P.from = m + "-01"; P.to = m + "-15"; }
  else if (which === "second") { P.from = m + "-16"; P.to = monthEnd(t); }
  else { P.from = m + "-01"; P.to = monthEnd(t); }
}
function summary(sec, { user, workers }) {
  if (!P.from) { const t = todayPH(); if (+t.slice(8) <= 15) setHalf("first"); else setHalf("second"); }
  sec.id = "letter";                                          // the print rules in style.css look for this id
  sec.innerHTML = `<h2 class="noprint">Payroll summary</h2><div class="noprint card"><p class="note" style="margin:0 0 10px">Days worked for payroll. Present and Late count as 1 day, Half-day as 0.5, Absent and On leave as 0. No pay amounts are kept here.</p>
    <div class="dctl" style="margin-top:0"><label>From<input type="date" id="sFrom" value="${P.from}"></label><label>To<input type="date" id="sTo" value="${P.to}"></label>
      <label>Site<select id="sSite"><option value="all">All sites</option>${SITES.map(s => `<option value="${s.k}"${P.site === s.k ? " selected" : ""}>${s.name}</option>`).join("")}</select></label></div>
    <div class="dctl"><button type="button" class="btn alt" data-q="first">1st to 15th</button><button type="button" class="btn alt" data-q="second">16th to end of month</button><button type="button" class="btn alt" data-q="month">Whole month</button>
      <button type="button" class="btn" id="sPrint">Print</button><button type="button" class="btn alt" id="sCsv">Download CSV</button></div></div><div id="sOut"><p class="empty">Loading...</p></div>`;
  const q = s => sec.querySelector(s); let rows = [];
  async function load() {
    const out = q("#sOut"); out.innerHTML = '<p class="empty">Loading...</p>';
    if (!P.from || !P.to || P.from > P.to) { out.innerHTML = '<p class="empty">Please choose a valid period.</p>'; return; }
    try {
      const docs = await getRange(P.from, P.to), days = new Set(docs.map(d => d.date)).size;
      const blocks = SITES.filter(s => P.site === "all" || P.site === s.k).map(s => {
        const mine = docs.filter(d => d.site === s.k);
        const ws = workers.filter(w => w.site === s.k && (w.active !== false || mine.some(d => d.marks && d.marks[w.id])));
        const lines = ws.map(w => { const c = Object.fromEntries(STATUS.map(x => [x.c, 0])); mine.forEach(d => { const m = d.marks && d.marks[w.id]; if (m && c[m] !== undefined) c[m]++; });
          return { site: s.name, name: w.name, c, total: STATUS.reduce((a, x) => a + c[x.c] * x.v, 0) }; });
        return { s, lines, days: mine.length };
      });
      rows = blocks.flatMap(b => b.lines);
      q("#sOut").innerHTML = `<p class="pt">Payroll summary: ${fmtD(P.from)} to ${fmtD(P.to)}</p>` + `<p class="note">Period: <b>${fmtD(P.from)}</b> to <b>${fmtD(P.to)}</b> &middot; ${days} day${days === 1 ? "" : "s"} with attendance saved</p>` +
        blocks.map(b => `<div class="card"><h3>${b.s.name} <small style="font-weight:400;color:var(--muted)">(${b.days} day${b.days === 1 ? "" : "s"} recorded)</small></h3>` + (b.lines.length ? `<div class="tablewrap"><table><thead><tr><th>Worker</th>${STATUS.map(x => `<th title="${x.t}">${x.c}</th>`).join("")}<th>Days counted</th></tr></thead><tbody>` +
          b.lines.map(l => `<tr><td>${esc(l.name)}</td>${STATUS.map(x => `<td>${l.c[x.c] || "·"}</td>`).join("")}<td><b>${l.total}</b></td></tr>`).join("") + `</tbody></table></div>` : '<p class="empty">No workers.</p>') + `</div>`).join("");
    } catch (err) { out.innerHTML = `<p class="empty">Could not load (${esc(errText(err))}).</p>`; }
  }
  q("#sFrom").onchange = e => { P.from = e.target.value; load(); };
  q("#sTo").onchange = e => { P.to = e.target.value; load(); };
  q("#sSite").onchange = e => { P.site = e.target.value; load(); };
  sec.addEventListener("click", e => { const b = e.target.closest("[data-q]"); if (b) { setHalf(b.dataset.q); q("#sFrom").value = P.from; q("#sTo").value = P.to; load(); } });
  q("#sPrint").onclick = () => window.print();
  q("#sCsv").onclick = () => {
    const head = ["Site", "Worker", ...STATUS.map(x => x.t), "Days counted"], esc2 = v => '"' + String(v).replace(/"/g, '""') + '"';
    const csv = [head, ...rows.map(r => [r.site, r.name, ...STATUS.map(x => r.c[x.c]), r.total])].map(r => r.map(esc2).join(",")).join("\r\n");
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv" })); a.download = "attendance-" + P.from + "-to-" + P.to + ".csv"; a.click(); URL.revokeObjectURL(a.href);
  };
  load();
}
export const summaryPage = { id: "summary", label: "Payroll summary", render: summary, hold: () => true };