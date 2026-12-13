// extras/tv.js - the TV Display: full-size screens that rotate (Letters, Schedule, PRs & Reimbursements, Payroll, Nest Watch, Ratings).
// Read-only. It never shows remarks, letter contents, photos, or payroll amounts.
import { esc, fmtWhen, page } from "../core/ui.js";
import { logout } from "../core/auth.js";
import { nestInfo, fmtDay } from "../core/nests.js";
import { summarize, starsHtml } from "../core/feedback.js";
import { PAYROLL_CUTOFFS } from "../core/payroll.js";

const TZ = "Asia/Manila", DWELL = 20, ORDER = ["For Review", "For Inspection", "Done", "Archive"];
const SCREENS = [{ k: "letters", t: "Letters" }, { k: "sched", t: "Schedule" }, { k: "pr", t: "PR / Reimb." }, { k: "payroll", t: "Payroll" }, { k: "nests", t: "Nests" }, { k: "rating", t: "Ratings" }];
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: TZ });
const addDays = (s, n) => { const d = new Date(s + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const nowMin = () => { const [h, m] = new Date().toLocaleTimeString("en-GB", { timeZone: TZ, hour12: false, hour: "2-digit", minute: "2-digit" }).split(":"); return +h * 60 + +m; };
const mins = t => t ? +t.slice(0, 2) * 60 + +t.slice(3, 5) : null;
const fmtT = t => { const [h, m] = t.split(":"); return (+h % 12 || 12) + ":" + m + (+h < 12 ? " AM" : " PM"); };
const fmtEvDay = s => new Date(s + "T00:00:00Z").toLocaleDateString("en-PH", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });
const byTime = (a, b) => (a.date + (a.startTime || "")).localeCompare(b.date + (b.startTime || ""));
const nowIn = v => { if (v.date !== today() || !v.startTime) return false; const s = mins(v.startTime), e = mins(v.endTime) ?? s + 60, n = nowMin(); return n >= s && n < e; };
const stamp = x => String(x.updatedAt || x.receivedAt || x.received || "");
const prevMonth = () => { const [y, m] = today().slice(0, 7).split("-").map(Number); return m === 1 ? (y - 1) + "-12" : y + "-" + String(m - 1).padStart(2, "0"); };
const kind = p => (p.type === "Reimbursement" ? "Reimbursement" : "PR");      // records saved before reimbursements existed are PRs
const payLabel = p => {
  const cut = PAYROLL_CUTOFFS.find(c => c.id === p.cutoff)?.label || p.cutoff;
  const [y, m] = String(p.month).split("-").map(Number);
  const month = new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-PH", { timeZone: "UTC", month: "long", year: "numeric" });
  return p.group + " \u00b7 " + month + " \u00b7 " + cut;
};

let inst = null;
export const tvUpdate = d => { if (inst) inst.update(d); };
export function closeTV() { if (inst) { inst.destroy(); inst = null; } }

// Slowly scrolls a box down, pauses, scrolls back up, pauses. Pauses while the mouse is over it.
// It moves the same list up and down, so no item is ever shown twice.
function autoScroll(box) {
  let pos = 0, dir = 1, wait = 3000, last = 0, hover = false, raf = 0;
  box.onmouseenter = () => { hover = true; }; box.onmouseleave = () => { hover = false; };
  const step = ts => {
    raf = requestAnimationFrame(step);
    const dt = Math.min(100, ts - (last || ts)); last = ts;
    const max = box.scrollHeight - box.clientHeight;
    if (max <= 2) { pos = 0; box.scrollTop = 0; return; }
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
  let data = { letters: first.letters || [], events: first.events || [], prs: first.prs || [], nests: first.nests || [], feedback: first.feedback || [], payrolls: first.payrolls || [] };
  let mode = "auto", level = 0, cur = null, elapsed = 0, dwell = DWELL, hover = false, stopScroll = null, lastTicker = "", secs = 0;
  const el = document.createElement("div");
  el.className = "tvx"; el.id = "tvx";
  el.innerHTML = `<header class="tvx-top"><div class="tvx-id"><div class="tvx-logos"><img class="tvx-seal tvx-seal-sariaya" src="assets/sariaya-seal.png" alt="Sariaya seal" onerror="this.style.display='none'"><img class="tvx-seal tvx-seal-menro" src="assets/menro-seal.png" alt="MENRO seal" onerror="this.style.display='none'"></div><div class="tvx-title"><b>MUNICIPAL ENVIRONMENT AND NATURAL RESOURCES OFFICE</b><span>Sariaya, Quezon</span></div></div><div class="tvx-dots" id="tvDots"></div><div class="tvx-clock"><b id="tvTime"></b><span id="tvDate"></span></div></header>
    <div class="tvx-prog"><i id="tvProg"></i></div>
    <main class="tvx-main" id="tvMain"></main>
    <div class="tvx-ticker"><span class="tvx-tlabel">LATEST UPDATES</span><div class="tvx-tview"><div class="tvx-track" id="tvTrack"></div></div></div>
    <footer class="tvx-foot"><div class="tvx-btns" id="tvModes"><button type="button" data-m="auto">Auto</button>${SCREENS.map(s => `<button type="button" data-m="${s.k}">${s.t}</button>`).join("")}<button type="button" id="tvLevel"></button></div>
      <div class="tvx-btns"><button type="button" id="tvFull">Full screen</button>${kiosk ? '<button type="button" id="tvOut">Log out</button>' : '<button type="button" id="tvExit">Exit TV mode</button>'}</div></footer>`;
  document.body.appendChild(el);
  const q = s => el.querySelector(s);

  // ---- what each screen shows ----
  const keep = s => level >= 2 || (s !== "Archive" && (level >= 1 || s !== "Done"));
  const LEVELS = ["Letters: active only", "Letters: + Done", "Letters: everything"];
  const empty = t => `<p class="tvx-empty">${t}</p>`;
  const activePR = () => data.prs.filter(p => p.office !== "Completed");
  // payroll batches of this month and last month (older ones are finished business)
  const recentPayrolls = () => data.payrolls.filter(p => String(p.month) >= prevMonth());
  const monthFb = () => data.feedback.filter(x => String(x.date || "") >= today().slice(0, 7) + "-01");
  const activeNests = () => data.nests.map(n => ({ n, i: nestInfo(n) })).filter(r => r.i.active).sort((a, b) => a.i.left - b.i.left);
  const has = k => k === "letters" ? true : k === "sched" ? data.events.some(v => v.status !== "Cancelled" && v.date >= today()) : k === "pr" ? activePR().length > 0 : k === "payroll" ? recentPayrolls().length > 0 : k === "nests" ? activeNests().length > 0 : monthFb().length > 0;
  const visible = () => SCREENS.filter(s => has(s.k));

  const BUILD = {
    letters() {
      const list = data.letters.filter(l => keep(l.status)).sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || String(b.receivedAt || b.received || "").localeCompare(String(a.receivedAt || a.received || "")));
      return { title: "Letters (" + list.length + ")", body: list.map(l => `<div class="tvx-row"><div class="tvx-main1"><b>${esc(l.subject)}</b><span>${esc(l.from)}</span></div><div class="tvx-meta"><em class="tvx-badge" data-s="${esc(l.status)}">${esc(l.status)}</em><span>${fmtWhen(l.receivedAt || l.received)} &middot; Assigned: ${esc(l.holder || "Unassigned")}</span></div></div>`).join("") || empty("No letters to show.") };
    },
    sched() {
      const t = today(), tm = addDays(t, 1);
      const col = (title, type) => {
        const mine = v => v.status !== "Cancelled" && (v.type === type || v.type === "shared"), list = f => data.events.filter(v => mine(v) && f(v.date)).sort(byTime);
        const item = (v, day) => { const now = nowIn(v); return `<div class="tvx-ev${now ? " now" : ""}"><time>${day ? fmtEvDay(v.date) + "<br>" : ""}${v.startTime ? fmtT(v.startTime) : "All day"}</time><div><b>${esc(v.title)}</b>${v.location ? `<span>${esc(v.location)}</span>` : ""}${v.type === "shared" ? "<span>Shared activity</span>" : ""}</div>${now ? "<em>Happening now</em>" : ""}</div>`; };
        const a = list(d => d === t), b = list(d => d === tm), c = list(d => d > tm).slice(0, 6);
        return `<div class="tvx-col"><h3>${title}</h3><h4>Today</h4>${a.map(v => item(v)).join("") || "<p>No activities today.</p>"}${b.length ? `<h4>Tomorrow</h4>${b.map(v => item(v)).join("")}` : ""}${c.length ? `<h4>Coming up</h4>${c.map(v => item(v, 1)).join("")}` : ""}</div>`;
      };
      return { title: "Schedule", body: `<div class="tvx-cols">${col("MENRO", "head")}${col("Department Activities", "department")}</div>` };
    },
    pr() {
      const list = activePR();
      return { title: "PRs & Reimbursements (" + list.length + ")", body: list.map(p => `<div class="tvx-row"><div class="tvx-main1"><b>${esc(p.title)}</b><span>${esc(kind(p))}${p.prNo ? " &middot; AIP Code " + esc(p.prNo) : ""}</span></div><div class="tvx-meta"><em class="tvx-badge" data-s="pr">${esc(p.office)}</em><span>Updated ${fmtWhen(p.updatedAt)}</span></div></div>`).join("") || empty("No purchase requests or reimbursements in progress.") };
    },
    payroll() {
      const list = recentPayrolls();
      return { title: "Payroll (" + list.length + ")", body: list.map(p => `<div class="tvx-row"><div class="tvx-main1"><b>${esc(p.group)}</b><span>${esc(payLabel(p).split(" \u00b7 ").slice(1).join(" \u00b7 "))}</span></div><div class="tvx-meta"><em class="tvx-badge" data-s="pr">${esc(p.location)}</em><span>Updated ${fmtWhen(p.updatedAt)}</span></div></div>`).join("") || empty("No payroll batches to show.") };
    },
    rating() {
      const t = summarize(monthFb()), max = Math.max(1, ...t.dist);
      const month = new Date().toLocaleDateString("en-PH", { timeZone: TZ, month: "long", year: "numeric" });
      return { title: "Client Rating - " + month, body: t.n ? `<div class="tvx-rate"><div class="tvx-rbig"><b>${t.overall.toFixed(1)}</b><span>out of 5</span>${starsHtml(t.overall)}<small>Based on ${t.n} client${t.n === 1 ? "" : "s"} this month</small></div>
        <div class="tvx-rdist">${t.dist.map((n, i) => `<div class="tvx-rr"><span>${5 - i} ★</span><div class="tvx-bar"><i style="width:${n / max * 100}%"></i></div><b>${n}</b></div>`).join("")}</div></div>` : empty("No ratings yet this month.") };
    },
    nests() {
      const list = activeNests();
      return { title: "Nest Watch (" + list.length + ")", body: `<div class="tvx-grid">` + list.map(({ n, i }) => {
        const big = i.left > 0 ? `<div class="tvx-num"><b>${i.left}</b><span>${i.left === 1 ? "day left" : "days left"}</span></div>` : `<div class="tvx-num"><b>${i.left === 0 ? "Today" : "+" + (-i.left)}</b><span>${i.left === 0 ? "expected to hatch" : (i.left === -1 ? "day overdue" : "days overdue")}</span></div>`;
        return `<div class="tvx-card" data-s="${esc(i.phase)}"><div class="tvx-ch"><b>${esc(n.name)}</b><em class="tvx-badge" data-s="${esc(i.phase)}">${esc(i.phase)}</em></div><span class="tvx-loc">${esc(n.location)}</span>${big}<div class="tvx-bar"><i style="width:${i.pct}%"></i></div><span class="tvx-sm">Day ${i.day} of ${i.total} &middot; expected ${fmtDay(i.hatch)}</span></div>`;
      }).join("") + `</div>` };
    }
  };

  // ---- showing a screen ----
  function dots() { q("#tvDots").innerHTML = visible().map(s => `<span class="${s.k === cur ? "on" : ""}" title="${s.t}"></span>`).join(""); }
  function fill() {                                           // replaces only the text inside, so the scroll position stays
    const s = BUILD[cur](); q("#tvH").textContent = s.title; q("#tvBody").innerHTML = s.body; dots();
    ticker();
  }
  function show(k) {
    if (stopScroll) { stopScroll(); stopScroll = null; }
    cur = k;
    q("#tvMain").innerHTML = `<section class="tvx-screen"><h2 class="tvx-h" id="tvH"></h2><div class="tvx-scroll" id="tvScroll"><div id="tvBody"></div></div></section>`;
    fill();
    const sc = q("#tvScroll"), over = sc.scrollHeight - sc.clientHeight;
    dwell = over > 2 ? Math.min(90, DWELL + over / 30 + 8) : DWELL;          // a long list gets more time to scroll
    elapsed = 0;
    const bar = q("#tvProg"); bar.style.animation = "none"; void bar.offsetWidth;
    if (mode === "auto") bar.style.animation = "tvxp " + dwell + "s linear forwards"; else bar.style.width = "0";
    stopScroll = autoScroll(sc);
    el.querySelectorAll("#tvModes [data-m]").forEach(b => b.classList.toggle("on", b.dataset.m === mode));
    q("#tvLevel").textContent = LEVELS[level];
  }
  function next() {
    const keys = visible().map(s => s.k), i = keys.indexOf(cur);
    show(keys[(i + 1) % keys.length] || "letters");
  }
  function ticker() {
    const items = [...data.letters.map(l => ({ t: stamp(l), h: `${esc(l.subject)} &ndash; ${esc(l.from)} &ndash; <b>${esc(l.status)}</b> &ndash; Assigned to ${esc(l.holder || "Unassigned")}` })),
      ...data.prs.map(p => ({ t: stamp(p), h: `${esc(kind(p))}: ${esc(p.title)} &ndash; now at <b>${esc(p.office)}</b>` })),
      ...recentPayrolls().map(p => ({ t: stamp(p), h: `Payroll: ${esc(payLabel(p))} &ndash; now at <b>${esc(p.location)}</b>` })),
      ...activeNests().map(({ n, i }) => ({ t: stamp(n), h: `Nest ${esc(n.name)} &ndash; ${esc(n.location)} &ndash; <b>${esc(i.label)}</b>` }))].sort((a, b) => b.t.localeCompare(a.t)).slice(0, 12);
    const html = items.length ? items.map(i => `<span class="tvx-seg">${i.h}</span>`).join("") : '<span class="tvx-seg">No updates yet</span>';
    if (html !== lastTicker) {                                // only restart the ticker when its text really changed
      lastTicker = html; const tr = q("#tvTrack"); tr.innerHTML = html + html;
      tr.style.animationDuration = Math.max(25, tr.scrollWidth / 2 / 90) + "s";
    }
  }
  function clock() {
    const n = new Date();
    q("#tvTime").textContent = n.toLocaleTimeString("en-PH", { timeZone: TZ, hour: "numeric", minute: "2-digit" });
    q("#tvDate").textContent = n.toLocaleDateString("en-PH", { timeZone: TZ, weekday: "long", year: "numeric", month: "long", day: "numeric" });
  }
  const tick = setInterval(() => {                            // every quarter second: time on screen, and when to move on
    if (!hover) elapsed += 0.25;
    if (mode === "auto" && elapsed >= dwell) next();
    if (++secs % 4 === 0) clock();
    if (secs % 120 === 0) fill();
  }, 250);
  q("#tvMain").onmouseenter = () => { hover = true; q("#tvProg").style.animationPlayState = "paused"; };
  q("#tvMain").onmouseleave = () => { hover = false; q("#tvProg").style.animationPlayState = "running"; };

  el.onclick = e => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.m) { mode = b.dataset.m; show(mode === "auto" ? (has(cur) ? cur : "letters") : mode); }
    else if (b.id === "tvLevel") { level = (level + 1) % 3; show(cur); }
    else if (b.id === "tvFull") { (document.fullscreenElement ? document.exitFullscreen() : el.requestFullscreen && el.requestFullscreen()).catch(() => {}); }
    else if (b.id === "tvExit") closeTV();
    else if (b.id === "tvOut") logout();
  };
  const onKey = e => { if (e.key === "Escape" && !kiosk) closeTV(); };
  document.addEventListener("keydown", onKey);
  document.body.classList.add("tv-on");
  clock(); show("letters");
  if (!kiosk) { try { const p = el.requestFullscreen && el.requestFullscreen(); if (p && p.catch) p.catch(() => {}); } catch (e) {} }

  inst = {
    update(d) {
      data = { letters: d.letters || data.letters, events: d.events || data.events, prs: d.prs || data.prs, nests: d.nests || data.nests, feedback: d.feedback || data.feedback, payrolls: d.payrolls || data.payrolls };
      if (mode === "auto" && !has(cur)) next(); else fill();
    },
    destroy() {
      clearInterval(tick); if (stopScroll) stopScroll(); document.removeEventListener("keydown", onKey);
      el.remove(); document.body.classList.remove("tv-on");
      try { if (document.fullscreenElement) document.exitFullscreen(); } catch (e) {}
    }
  };
}

// Sir JC's page: a button that opens the display on this computer.
export const tvPage = { id: "tv", label: "TV Display", render: (sec, ctx) => {
  page(sec, "TV Display", "A read-only screen for the office TV. It rotates between Letters, Schedule, PRs and Reimbursements, Payroll, Nest Watch and the client rating.",
    `<div class="card"><button type="button" class="btn" id="tvOpen">Open TV Display</button>
      <p class="note">Press Esc to leave it. The TV in the office should log in with its own account, so it stays read-only.</p></div>`);
  sec.querySelector("#tvOpen").onclick = () => openTV({ letters: ctx.letters, events: ctx.events, prs: ctx.prs, nests: ctx.nests, feedback: ctx.feedback, payrolls: ctx.payrolls });
} };