// sides/menro.js - Sir JC. Round 1: dashboard counts, all letters, archive, and the one-time import.
import { inspectionPage } from "../extras/inspection.js";
import { outgoingPage } from "../extras/outgoing.js";
import { reportPage } from "../extras/report.js";
import { tvPage } from "../extras/tv.js";
import { prPage } from "../extras/pr.js";
import { nestPage } from "../extras/nests.js";
import { payrollPage } from "../extras/payroll.js";
import { budgetPage } from "../extras/budget.js";
import { documentsPage } from "../extras/documents.js";
import { schedulePage } from "../extras/schedule.js";
import { page, lettersTable, esc } from "../core/ui.js";
import { STATUSES, importOld, isForwarded } from "../core/letters.js";
import { signatoriesPage } from "../extras/signatories.js";
import { inventoryPage } from "../extras/inventory.js";
import { trackPage } from "../extras/track.js";
import { wipePage } from "../extras/wipe.js";
import { tasksPage } from "../extras/tasks.js";
import { trashPage } from "../extras/trash.js";

// same colors the status badges already use in style.css
const STATUS_COLORS = { "For Review": "#c99a46", "For Inspection": "#628aa5", "Done": "#52876a", "Archive": "#929c95" };

// a letter waiting this many days (or more) gets a red tag
const LATE_DAYS = 7;

// how many months the "letters per month" chart shows
const MONTHS_SHOWN = 6;

// the status picked on the "All letters" page ("" = show everything except Archive)
let allFilter = "";

// donut chart drawn with plain SVG (no library, works offline)
function donut(letters) {
  const total = letters.length;
  let used = 0;
  const rings = STATUSES.map(s => {
    const n = letters.filter(l => l.status === s).length;
    if (!n) return "";
    const pct = n / total * 100;
    const ring = `<circle r="15.9155" cx="21" cy="21" fill="none" stroke="${STATUS_COLORS[s] || "#929c95"}" stroke-width="5" stroke-dasharray="${pct} ${100 - pct}" stroke-dashoffset="${25 - used}"></circle>`;
    used += pct;
    return ring;
  }).join("");
  const legend = STATUSES.map(s => {
    const n = letters.filter(l => l.status === s).length;
    const pct = total ? Math.round(n / total * 100) : 0;
    return `<li><i style="background:${STATUS_COLORS[s] || "#929c95"}"></i><span>${s}</span><b>${n}</b><small>${pct}%</small></li>`;
  }).join("");
  return `<div class="dn">
    <svg viewBox="0 0 42 42" role="img" aria-label="Letters by status">
      <circle r="15.9155" cx="21" cy="21" fill="none" stroke="#edf0ed" stroke-width="5"></circle>
      ${rings}
      <text x="21" y="21.5" text-anchor="middle" class="dn-total">${total}</text>
      <text x="21" y="26.5" text-anchor="middle" class="dn-label">letters</text>
    </svg>
    <ul class="dn-legend">${legend}</ul></div>`;
}

// bar chart of letters received per month (last MONTHS_SHOWN months, Philippine time)
function monthly(letters) {
  const manila = d => d.toLocaleDateString("en-CA", { timeZone: "Asia/Manila" }).slice(0, 7);   // "2026-12"
  const monthOf = l => {
    const s = String(l.receivedAt || l.received || "");
    if (!s) return "";
    if (s.length <= 10) return s.slice(0, 7);          // old letters only have a date
    const d = new Date(s);
    return isNaN(d) ? "" : manila(d);
  };
  let [y, m] = manila(new Date()).split("-").map(Number);
  const months = [];
  for (let i = 0; i < MONTHS_SHOWN; i++) {
    months.unshift(y + "-" + String(m).padStart(2, "0"));
    if (--m === 0) { m = 12; y--; }
  }
  const counts = Object.fromEntries(months.map(k => [k, 0]));
  letters.forEach(l => { const k = monthOf(l); if (k in counts) counts[k]++; });
  const max = Math.max(1, ...months.map(k => counts[k]));
  const total = months.reduce((a, k) => a + counts[k], 0);
  const cols = months.map((k, i) => {
    const [yy, mm] = k.split("-").map(Number);
    const name = new Date(yy, mm - 1, 1).toLocaleDateString("en-PH", { month: "short" });
    const h = counts[k] ? Math.max(6, Math.round(counts[k] / max * 130)) : 2;
    return `<div class="mb-col${i === months.length - 1 ? " now" : ""}" title="${counts[k]} letters in ${name} ${yy}"><span class="mb-n">${counts[k]}</span><i class="mb-bar" style="height:${h}px"></i><span class="mb-l">${name}<br>${yy}</span></div>`;
  }).join("");
  return `<div class="mb" role="img" aria-label="Letters received per month">${cols}</div>
    <p class="note" style="margin:12px 0 0">${total} letters received in the last ${MONTHS_SHOWN} months. Counts every letter, including Done and Archive.</p>`;
}

// the oldest letters that are still waiting for review (click one to open it)
function needsAttention(letters) {
  const now = Date.now();
  const waiting = letters
    .filter(l => l.status === "For Review")
    .map(l => {
      const t = new Date(l.receivedAt || l.received || "").getTime();
      return { l, days: isNaN(t) ? null : Math.floor((now - t) / 864e5) };
    })
    .sort((a, b) => (b.days ?? -1) - (a.days ?? -1))
    .slice(0, 5);
  if (!waiting.length) return `<p class="empty">Nothing is waiting for review. Nice.</p>`;
  return `<ul class="list">` + waiting.map(({ l, days }) => {
    const late = days !== null && days >= LATE_DAYS;
    const label = days === null ? "No date" : days === 0 ? "Today" : days + (days === 1 ? " day" : " days");
    return `<li data-open="${esc(l.id)}"><span><b>${esc(l.subject || "(no subject)")}</b><br><small class="note">${esc(l.from || "")}${l.holder && l.holder !== "Unassigned" ? " &middot; " + esc(l.holder) : ""}</small></span><span class="tag${late ? " late" : ""}">${label}</span></li>`;
  }).join("") + `</ul>`;
}

// today's activities from the schedule (cancelled ones are left out)
function todaySchedule(events) {
  const d = new Date();
  const today = new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
  const fmtT = t => { if (!t) return "All day"; const [h, m] = t.split(":"); return (+h % 12 || 12) + ":" + m + (+h < 12 ? " AM" : " PM"); };
  const list = (events || [])
    .filter(v => v.date === today && v.status !== "Cancelled")
    .sort((a, b) => (a.startTime || "").localeCompare(b.startTime || ""));
  if (!list.length) return `<p class="empty">Nothing scheduled for today.</p>`;
  return `<ul class="list">` + list.map(v =>
    `<li><span><b>${esc(v.title)}</b>${v.location ? `<br><small class="note">${esc(v.location)}</small>` : ""}</span><span class="tag">${fmtT(v.startTime)}</span></li>`
  ).join("") + `</ul>`;
}

// NEW: greeting banner at the top of the dashboard (uses Philippine time)
function welcomeBanner(user, waiting, fwd) {
  const hour = Number(new Date().toLocaleString("en-US", { timeZone: "Asia/Manila", hour: "numeric", hour12: false })) % 24;
  const hello = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const date = new Date().toLocaleDateString("en-PH", { weekday: "long", year: "numeric", month: "long", day: "numeric", timeZone: "Asia/Manila" });
  const bits = [];
  if (waiting) bits.push(waiting + (waiting === 1 ? " letter is" : " letters are") + " waiting for review");
  if (fwd) bits.push(fwd + (fwd === 1 ? " was" : " were") + " forwarded to you");
  const line = bits.length ? bits.join(", and ") + "." : "You're all caught up. Nothing is waiting right now.";
  return `<div class="welcome">
    <div>
      <small>${esc(date)}</small>
      <b class="welcome-title">${hello}${user && user.name ? ", " + esc(user.name) : ""}</b>
      <p class="welcome-text">${line}</p>
    </div>
  </div>`;
}

// the "All letters" page, with a status dropdown
function allLetters(sec, ctx) {
  const base = ctx.letters.filter(l => l.status !== "Archive");
  const list = allFilter ? base.filter(l => l.status === allFilter) : base;
  const options = STATUSES.filter(s => s !== "Archive")
    .map(s => `<option value="${s}"${s === allFilter ? " selected" : ""}>${s}</option>`).join("");
  page(sec, "All letters" + (allFilter ? " - " + allFilter : ""), "",
    `<div class="row"><label style="max-width:240px">Status<select id="allF"><option value="">All (except Archive)</option>${options}</select></label></div>
     <div class="card">${lettersTable(list)}</div>`);
  sec.querySelector("#allF").onchange = e => { allFilter = e.target.value; allLetters(sec, ctx); };
}

export const pages = [
  { id: "dash", label: "Dashboard", render: (sec, { letters, user, events, go }) => {
      allFilter = "";   // start fresh every time the dashboard is shown
      const c = s => letters.filter(l => l.status === s).length;
      // same rule as the Final review page, so the two numbers always match
      const fwd = letters.filter(l => l.status !== "Archive" && isForwarded(l)).length;
      const card = (cls, n, text, to, filter) =>
        `<button type="button" class="stat${cls}" data-go="${to}"${filter ? ` data-f="${filter}"` : ""}><b>${n}</b>${text}</button>`;
      page(sec, "Dashboard", "", welcomeBanner(user, c("For Review"), fwd) + `<div class="stats">` +   // NEW: banner added before the stat cards
        STATUSES.map((s, i) => card(i === 0 ? " wait" : "", c(s), s, s === "Archive" ? "archive" : "all", s === "Archive" ? "" : s)).join("") +
        card("", fwd, "Forwarded to you", "final", "") + `</div>
        <div class="two">
          <div class="card"><h3>Needs attention</h3>${needsAttention(letters)}</div>
          <div class="card"><h3>Today's schedule</h3>${todaySchedule(events)}</div>
        </div>
        <div class="card"><h3>Letters by status</h3>${donut(letters)}</div>
        <div class="card"><h3>Letters received per month</h3>${monthly(letters)}</div>
        <div class="card"><h3>Bring over the old letters</h3>
          <p class="note" style="margin:0 0 12px">Copies the letters saved in this browser by the old app into the shared database. Letters already copied are skipped, and nothing is deleted.</p>
          <button type="button" class="btn" id="imp">Upload saved letters</button> <span id="impMsg" class="note"></span></div>`);
      sec.querySelectorAll("[data-go]").forEach(b => {
        b.onclick = () => { allFilter = b.dataset.f || ""; go(b.dataset.go); };
      });
      sec.querySelector("#imp").onclick = async e => {
        if (!confirm("Copy the old saved letters into the shared database?")) return;
        e.target.disabled = true;
        const msg = sec.querySelector("#impMsg");
        try {
          const r = await importOld(user.name);
          msg.textContent = r.none ? "No old letters were found in this browser." : "Done. Added " + r.added + ", skipped " + r.skipped + " already there.";
        } catch (err) { msg.textContent = "Could not finish (" + (err.code || err.message) + ")."; }
        e.target.disabled = false;
      };
    } },
  { id: "final", label: "Final review", render: (sec, { letters }) => {
      const list = letters.filter(l => l.status !== "Archive" && isForwarded(l));
      page(sec, "Final review (" + list.length + ")", "Letters Jean forwarded to you. Open one to change its status, return it, or authorize the Archive.", `<div class="card">${lettersTable(list)}</div>`);
    } },
  { id: "all", label: "All letters", render: allLetters },
  { id: "archive", label: "Archive", render: (sec, { letters }) =>
      page(sec, "Archive", "Letters you authorized for the archive.", `<div class="card">${lettersTable(letters.filter(l => l.status === "Archive"))}</div>`) }
];
pages.push(trackPage);
pages.push(schedulePage);
pages.push(prPage, nestPage, payrollPage, budgetPage, documentsPage, inspectionPage, outgoingPage, reportPage, tvPage);
pages.push(signatoriesPage);
pages.push(inventoryPage);
pages.push(wipePage);
pages.push(tasksPage);
pages.push(trashPage);