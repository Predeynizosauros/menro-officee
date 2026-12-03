// extras/tv.js - the TV Display: read-only letter tracker, schedule, and a moving ticker.
// It never shows remarks or letter contents: only subject, sender / office, status, time received, assigned person.
import { esc, fmtWhen, page } from "../core/ui.js";
import { logout } from "../core/auth.js";

const TZ = "Asia/Manila", ORDER = ["For Review", "For Inspection", "Done", "Archive"];
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: TZ });
const addDays = (s, n) => { const d = new Date(s + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const nowMin = () => { const [h, m] = new Date().toLocaleTimeString("en-GB", { timeZone: TZ, hour12: false, hour: "2-digit", minute: "2-digit" }).split(":"); return +h * 60 + +m; };
const mins = t => t ? +t.slice(0, 2) * 60 + +t.slice(3, 5) : null;
const fmtT = t => { const [h, m] = t.split(":"); return (+h % 12 || 12) + ":" + m + (+h < 12 ? " AM" : " PM"); };
const fmtDay = s => new Date(s + "T00:00:00Z").toLocaleDateString("en-PH", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });
const byTime = (a, b) => (a.date + (a.startTime || "")).localeCompare(b.date + (b.startTime || ""));
const nowIn = v => { if (v.date !== today() || !v.startTime) return false; const s = mins(v.startTime), e = mins(v.endTime) ?? s + 60, n = nowMin(); return n >= s && n < e; };

let inst = null;
export const tvUpdate = d => { if (inst) inst.update(d); };
export function closeTV() { if (inst) { inst.destroy(); inst = null; } }

// Slowly scrolls a box down, pauses, scrolls back up, pauses. Pauses while the mouse is over it.
// It moves the same list up and down, so no letter is ever shown twice.
function autoScroll(box) {
  let pos = 0, dir = 1, wait = 3000, last = 0, hover = false, raf = 0;
  box.onmouseenter = () => { hover = true; }; box.onmouseleave = () => { hover = false; };
  const step = ts => {
    raf = requestAnimationFrame(step);
    const dt = Math.min(100, ts - (last || ts)); last = ts;
    const max = box.scrollHeight - box.clientHeight;
    if (max <= 2) { pos = 0; box.scrollTop = 0; return; }       // short list: no movement
    if (hover) { pos = box.scrollTop; return; }
    if (wait > 0) { wait -= dt; return; }
    pos = Math.min(max, Math.max(0, pos + dir * dt * (dir > 0 ? 0.03 : 0.08)));
    box.scrollTop = pos;
    if (dir > 0 && pos >= max - 1) { dir = -1; wait = 4000; } else if (dir < 0 && pos <= 1) { dir = 1; wait = 4000; }
  };
  raf = requestAnimationFrame(step);
  return () => cancelAnimationFrame(raf);
}

export function openTV(first, { kiosk = false } = {}) {
  closeTV();
  let data = { letters: first.letters || [], events: first.events || [], prs: first.prs || [] }, view = "all", level = 0, stopScroll = null, lastTicker = "";
  const el = document.createElement("div");
  el.className = "tv"; el.id = "tv";
  el.innerHTML = `<header class="tv-top"><div><b>MUNICIPAL ENVIRONMENT AND NATURAL RESOURCES OFFICE</b><span>Sariaya, Quezon</span></div><div class="tv-clock"><b id="tvTime"></b><span id="tvDate"></span></div></header>
    <div class="tv-body" id="tvBody"></div>
    <div class="tv-ticker"><span class="tv-tlabel">LATEST LETTER UPDATES</span><div class="tv-tview"><div class="tv-track" id="tvTrack"></div></div></div>
    <footer class="tv-foot"><div class="tv-views" role="group" aria-label="Display view"><button type="button" data-v="all" class="on">Combined</button><button type="button" data-v="letters">Letters</button><button type="button" data-v="sched">Schedule</button><button type="button" data-v="pr">PR</button><button type="button" id="tvLevel"></button></div>
      <div class="tv-views"><button type="button" id="tvFull">Full screen</button>${kiosk ? '<button type="button" id="tvOut">Log out</button>' : '<button type="button" id="tvExit">Exit TV mode</button>'}</div></footer>`;
  document.body.appendChild(el);
  const q = s => el.querySelector(s);

  const keep = s => level >= 2 || (s !== "Archive" && (level >= 1 || s !== "Done"));
  const LEVELS = ["Showing: active letters", "Showing: active + Done", "Showing: everything"];
  const rows = () => data.letters.filter(l => keep(l.status)).sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || String(b.receivedAt || b.received || "").localeCompare(String(a.receivedAt || a.received || "")));
  const lrow = l => `<div class="tvl"><div class="tvl-main"><b>${esc(l.subject)}</b><span>${esc(l.from)}</span></div><div class="tvl-meta"><em class="tvl-st" data-s="${esc(l.status)}">${esc(l.status)}</em><span>${fmtWhen(l.receivedAt || l.received)}</span><span>Assigned: ${esc(l.holder || "Unassigned")}</span></div></div>`;

  function schedCol(title, type) {
    const t = today(), tm = addDays(t, 1), mine = v => v.status !== "Cancelled" && (v.type === type || v.type === "shared");
    const list = f => data.events.filter(v => mine(v) && f(v.date)).sort(byTime);
    const item = (v, day) => { const now = nowIn(v); return `<div class="tv-item${now ? " now" : ""}"><time>${day ? fmtDay(v.date) + "<br>" : ""}${v.startTime ? fmtT(v.startTime) : "All day"}</time><div><b>${esc(v.title)}</b>${v.location ? `<span>${esc(v.location)}</span>` : ""}${v.type === "shared" ? "<span>Shared activity</span>" : ""}</div>${now ? "<em>Happening now</em>" : ""}</div>`; };
    const a = list(d => d === t), b = list(d => d === tm), c = list(d => d > tm).slice(0, 5);
    return `<h2>${title}</h2><h3>Today</h3>${a.map(v => item(v)).join("") || "<p>No activities today.</p>"}${b.length ? `<h3>Tomorrow</h3>${b.map(v => item(v)).join("")}` : ""}${c.length ? `<h3>Coming up</h3>${c.map(v => item(v, 1)).join("")}` : ""}`;
  }

  function build() {                                          // lays out the columns (only when the view changes)
    if (stopScroll) { stopScroll(); stopScroll = null; }
    const body = q("#tvBody"), L = '<div class="tv-col lc"><h2 id="tvCount">Letter Tracker</h2><div class="tv-scroll" id="tvScroll"><div id="tvList"></div></div></div>';
    const S = '<div class="tv-col" id="tvHead"></div><div class="tv-col" id="tvDept"></div>';
    const P = '<div class="tv-col lc"><h2 id="tvPrCount">Purchase Requests</h2><div class="tv-scroll" id="tvPrScroll"><div id="tvPrList"></div></div></div>';
    body.style.gridTemplateColumns = view === "all" ? "1.5fr 1fr 1fr 1fr" : view === "letters" || view === "pr" ? "1fr" : "";
    body.innerHTML = view === "all" ? L + P + S : view === "letters" ? L : view === "pr" ? P : S;
    q("#tvLevel").textContent = LEVELS[level];
    el.querySelectorAll("[data-v]").forEach(b => b.classList.toggle("on", b.dataset.v === view));
    fill(); fillSched();
    const s1 = q("#tvScroll") ? autoScroll(q("#tvScroll")) : null, s2 = q("#tvPrScroll") ? autoScroll(q("#tvPrScroll")) : null;
    stopScroll = () => { if (s1) s1(); if (s2) s2(); };
  }
  function fill() {                                           // updates the letters and the ticker without touching the scroll position
    const list = rows(), box = q("#tvList");
    if (box) { box.innerHTML = list.map(lrow).join("") || "<p>No letters to show.</p>"; q("#tvCount").textContent = "Letter Tracker (" + list.length + ")"; }
    const prList = data.prs.filter(x => x.office !== "Completed"), prBox = q("#tvPrList");
    if (prBox) {
      prBox.innerHTML = prList.map(x => `<div class="tvl"><div class="tvl-main"><b>${esc(x.title)}</b><span>${x.prNo ? "PR No. " + esc(x.prNo) : "Purchase request"}</span></div><div class="tvl-meta"><em class="tvl-st">${esc(x.office)}</em><span>Updated ${fmtWhen(x.updatedAt)}</span></div></div>`).join("") || "<p>No purchase requests in progress.</p>";
      q("#tvPrCount").textContent = "Purchase Requests (" + prList.length + ")";
    }
    const stamp = x => String(x.updatedAt || x.receivedAt || x.received || "");
    const items = [...data.letters.map(l => ({ t: stamp(l), h: `${esc(l.subject)} &ndash; ${esc(l.from)} &ndash; <b>${esc(l.status)}</b> &ndash; Assigned to ${esc(l.holder || "Unassigned")}` })),
      ...data.prs.map(x => ({ t: stamp(x), h: `PR: ${esc(x.title)} &ndash; now at <b>${esc(x.office)}</b>` }))].sort((a, b) => b.t.localeCompare(a.t)).slice(0, 10);
    const html = items.length ? items.map(i => `<span class="tv-seg">${i.h}</span>`).join("") : '<span class="tv-seg">No updates yet</span>';
    if (html !== lastTicker) {                                // only restart the ticker when its text really changed
      lastTicker = html;
      const tr = q("#tvTrack"); tr.innerHTML = html + html;
      tr.style.animationDuration = Math.max(25, tr.scrollWidth / 2 / 90) + "s";
    }
  }
  function fillSched() { if (q("#tvHead")) { q("#tvHead").innerHTML = schedCol("MENRO", "head"); q("#tvDept").innerHTML = schedCol("Department Activities", "department"); } }
  function tick() {
    const n = new Date();
    q("#tvTime").textContent = n.toLocaleTimeString("en-PH", { timeZone: TZ, hour: "numeric", minute: "2-digit" });
    q("#tvDate").textContent = n.toLocaleDateString("en-PH", { timeZone: TZ, weekday: "long", year: "numeric", month: "long", day: "numeric" });
    if (n.getSeconds() % 30 === 0) fillSched();
  }

  el.onclick = e => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.v) { view = b.dataset.v; build(); }
    else if (b.id === "tvLevel") { level = (level + 1) % 3; build(); }
    else if (b.id === "tvFull") { (document.fullscreenElement ? document.exitFullscreen() : el.requestFullscreen && el.requestFullscreen()).catch(() => {}); }
    else if (b.id === "tvExit") closeTV();
    else if (b.id === "tvOut") logout();
  };
  const onKey = e => { if (e.key === "Escape" && !kiosk) closeTV(); };
  document.addEventListener("keydown", onKey);
  const clock = setInterval(tick, 1000);
  document.body.classList.add("tv-on");
  build(); tick();
  if (!kiosk) { try { const p = el.requestFullscreen && el.requestFullscreen(); if (p && p.catch) p.catch(() => {}); } catch (e) {} }

  inst = {
    update(d) { data = { letters: d.letters || data.letters, events: d.events || data.events, prs: d.prs || data.prs }; fill(); fillSched(); },
    destroy() {
      clearInterval(clock); if (stopScroll) stopScroll(); document.removeEventListener("keydown", onKey);
      el.remove(); document.body.classList.remove("tv-on");
      try { if (document.fullscreenElement) document.exitFullscreen(); } catch (e) {}
    }
  };
}

// Sir JC's page: a button that opens the display on this computer.
export const tvPage = { id: "tv", label: "TV Display", render: (sec, ctx) => {
  page(sec, "TV Display", "A read-only screen for the office TV: letters, the schedule, and a moving ticker.",
    `<div class="card"><button type="button" class="btn" id="tvOpen">Open TV Display</button>
      <p class="note">Press Esc to leave it. The TV in the office should log in with its own account, so it stays read-only.</p></div>`);
  sec.querySelector("#tvOpen").onclick = () => openTV({ letters: ctx.letters, events: ctx.events, prs: ctx.prs });
} };