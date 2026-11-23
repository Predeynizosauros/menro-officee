// extras/schedule.js - the Schedule page (month / week / agenda). Used by Sir JC and Jean.
import { esc } from "../core/ui.js";
import { TYPE_LABEL, saveEvent, deleteEvent, canEditEvent, canAddEvent } from "../core/events.js";

const iso = d => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const D = s => new Date(s + "T00:00");
const addDays = (s, n) => { const d = D(s); d.setDate(d.getDate() + n); return iso(d); };
const weekStart = s => addDays(s, -D(s).getDay());
const today = () => iso(new Date());
const fmtShort = s => D(s).toLocaleDateString("en-PH", { month: "short", day: "numeric" });
const fmtT = t => { if (!t) return ""; const [h, m] = t.split(":"); return (+h % 12 || 12) + ":" + m + (+h < 12 ? " AM" : " PM"); };
const byTime = (a, b) => (a.date + (a.startTime || "")).localeCompare(b.date + (b.startTime || ""));
const tl = v => v.startTime ? fmtT(v.startTime) + (v.endTime ? " - " + fmtT(v.endTime) : "") : "All day";
const st = { view: "month", cur: today(), filter: "all", modal: false };

const evBtn = v => `<button type="button" class="schedule-event${v.type === "department" ? " event-department" : v.type === "shared" ? " event-shared" : ""}${v.status === "Cancelled" ? " cancelled" : ""}" data-ev="${esc(v.id)}" title="${esc(v.title)}">${esc((v.startTime ? fmtT(v.startTime) + " " : "") + v.title)}</button>`;
const agendaItem = v => `<div class="agenda-event" data-ev="${esc(v.id)}" tabindex="0"><div class="agenda-date">${fmtShort(v.date)}${v.status !== "Scheduled" ? " &middot; " + esc(v.status) : ""}</div><h3>${esc(v.title)}</h3><div class="agenda-meta"><span>${tl(v)}</span>${v.location ? `<span>${esc(v.location)}</span>` : ""}${v.assigned ? `<span>${esc(v.assigned)}</span>` : ""}</div><span class="agenda-type type-${v.type}">${TYPE_LABEL[v.type] || ""}</span></div>`;

function month(evs) {
  const d = D(st.cur); d.setDate(1); const m = d.getMonth();
  let h = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(x => `<div class="schedule-weekday">${x}</div>`).join("");
  const start = addDays(iso(d), -d.getDay()), weeks = Math.ceil((d.getDay() + new Date(d.getFullYear(), m + 1, 0).getDate()) / 7);
  for (let i = 0; i < weeks * 7; i++) {
    const ds = addDays(start, i), e = evs(ds);
    h += `<div class="schedule-day${D(ds).getMonth() !== m ? " outside-month" : ""}${ds === today() ? " today" : ""}" data-date="${ds}"><span class="schedule-day-number">${D(ds).getDate()}</span>${e.slice(0, 3).map(evBtn).join("")}${e.length > 3 ? `<span class="schedule-more" data-week="${ds}">+${e.length - 3} more</span>` : ""}</div>`;
  }
  return { title: d.toLocaleDateString("en-PH", { month: "long", year: "numeric" }), html: h, cls: "" };
}
function week(evs) {
  const s = weekStart(st.cur); let head = "", cols = "";
  for (let i = 0; i < 7; i++) {
    const ds = addDays(s, i), list = evs(ds);
    head += `<div class="week-day-heading"><span>${D(ds).toLocaleDateString("en-PH", { weekday: "short" })}</span><strong>${D(ds).getDate()}</strong></div>`;
    cols += `<div class="week-day-column" data-date="${ds}">${list.length ? list.map(evBtn).join("") : '<span class="week-empty">No activities</span>'}</div>`;
  }
  return { title: fmtShort(s) + " - " + fmtShort(addDays(s, 6)), html: head + cols, cls: " week-view" };
}
function agenda(events, vis) {
  const d = D(st.cur); d.setDate(1); const pre = iso(d).slice(0, 7);
  const list = events.filter(v => v.date.startsWith(pre) && vis(v)).sort(byTime);
  return { title: d.toLocaleDateString("en-PH", { month: "long", year: "numeric" }), html: list.map(agendaItem).join("") || '<div class="schedule-empty">Nothing scheduled this month.</div>', cls: " agenda-view" };
}

function render(sec, ctx) {
  const { user, events } = ctx;
  sec.id = "sched";
  const vis = v => st.filter === "all" || v.type === st.filter || v.type === "shared";
  const evs = ds => events.filter(v => v.date === ds && vis(v)).sort(byTime);
  const view = st.view === "week" ? week(evs) : st.view === "agenda" ? agenda(events, vis) : month(evs);
  const t = today(), act = events.filter(v => v.status !== "Cancelled");
  const up = act.filter(v => v.date >= t && vis(v)).sort(byTime).slice(0, 6);
  const fb = (k, n) => `<button type="button" class="schedule-filter${st.filter === k ? " active" : ""}" data-f="${k}">${n}</button>`;
  sec.innerHTML = `
  <div class="schedule-header"><div><p class="schedule-eyebrow">MENRO OFFICE MANAGEMENT</p><h1>Office Schedule</h1><p class="schedule-subtitle">Monitor appointments, department activities, and upcoming engagements.</p></div>
    ${canAddEvent(user) ? '<button type="button" class="schedule-add-btn" id="sAdd">+ Add Schedule</button>' : ""}</div>
  <div class="schedule-overview">
    <article class="schedule-stat"><span class="schedule-stat-label">Today's Activities</span><strong>${act.filter(v => v.date === t).length}</strong><span class="schedule-stat-caption">Scheduled for today</span></article>
    <article class="schedule-stat"><span class="schedule-stat-label">This Week</span><strong>${act.filter(v => v.date >= t && v.date <= addDays(weekStart(t), 6)).length}</strong><span class="schedule-stat-caption">Upcoming engagements</span></article>
    <article class="schedule-stat"><span class="schedule-stat-label">Department Activities</span><strong>${act.filter(v => v.type === "department" && v.date >= t).length}</strong><span class="schedule-stat-caption">Office programs and fieldwork</span></article></div>
  <div class="schedule-layout"><div class="schedule-calendar-card">
    <div class="schedule-toolbar"><div class="schedule-navigation"><button type="button" class="schedule-today-btn" id="sToday">Today</button><button type="button" class="schedule-nav-btn" id="sPrev" aria-label="Previous">&#8249;</button><button type="button" class="schedule-nav-btn" id="sNext" aria-label="Next">&#8250;</button><h2>${view.title}</h2></div>
      <select id="sView" class="schedule-select" aria-label="Calendar view"><option value="month"${st.view === "month" ? " selected" : ""}>Month</option><option value="week"${st.view === "week" ? " selected" : ""}>Week</option><option value="agenda"${st.view === "agenda" ? " selected" : ""}>Agenda</option></select></div>
    <div class="schedule-filters">${fb("all", "All Schedules")}${fb("head", "MENRO")}${fb("department", "Department Activities")}</div>
    <div class="schedule-legend"><span><i class="legend-dot head-dot"></i> MENRO</span><span><i class="legend-dot department-dot"></i> Department</span><span><i class="legend-dot shared-dot"></i> Shared Activity</span></div>
    <div class="schedule-calendar${view.cls}">${view.html}</div></div>
    <aside class="schedule-agenda-card"><p class="schedule-eyebrow">YOUR OVERVIEW</p><h2>Upcoming Activities</h2><p class="agenda-description">A quick look at the next scheduled engagements.</p>
      <div class="schedule-upcoming">${up.map(agendaItem).join("") || '<div class="schedule-empty">No upcoming activities yet.</div>'}</div></aside></div>
  <div class="schedule-modal" id="sModal" hidden><div class="schedule-modal-backdrop" data-close></div>
    <div class="schedule-modal-panel" role="dialog" aria-modal="true"><div class="schedule-modal-header"><div><p class="schedule-eyebrow">MENRO OFFICE</p><h2 id="sTitle">Add Schedule</h2></div><button type="button" class="schedule-close-btn" data-close aria-label="Close">&times;</button></div>
    <form id="sForm" class="schedule-form"><input type="hidden" name="eventId">
      <label>Activity or Appointment<input name="title" maxlength="150" required></label>
      <div class="schedule-form-row"><label>Schedule Type<select name="type"><option value="head">MENRO</option><option value="department">Department Activity</option><option value="shared">Shared Activity</option></select></label><label>Date<input name="date" type="date" required></label></div>
      <div class="schedule-form-row"><label>Start Time<input name="startTime" type="time"></label><label>End Time<input name="endTime" type="time"></label></div>
      <label>Location<input name="location" maxlength="200"></label><label>Assigned Personnel<input name="assigned" maxlength="250"></label>
      <label>Status<select name="status"><option>Scheduled</option><option>Ongoing</option><option>Completed</option><option>Cancelled</option></select></label>
      <label>Description / Notes<textarea name="description" rows="3" maxlength="1000"></textarea></label>
      <div class="schedule-form-actions"><button type="button" id="sDel" class="schedule-cancel-btn" hidden>Delete</button><button type="button" class="schedule-cancel-btn" data-close>Cancel</button><button type="submit" id="sSave" class="schedule-add-btn">Save Schedule</button></div>
      <p id="sMsg" class="schedule-form-message" role="status"></p></form></div></div>`;

  const again = () => render(sec, ctx);
  const modal = sec.querySelector("#sModal"), f = sec.querySelector("#sForm"), msg = sec.querySelector("#sMsg");
  const close = () => { modal.hidden = true; st.modal = false; again(); };
  function open(id, date) {
    f.reset(); msg.textContent = "";
    const v = id ? events.find(x => x.id === id) : null, ro = !!v && !canEditEvent(v, user);
    if (v) { ["title", "type", "date", "startTime", "endTime", "location", "assigned", "description", "status"].forEach(k => { f.elements[k].value = v[k] || ""; }); f.elements.eventId.value = v.id; }
    else { f.elements.date.value = date || today(); f.elements.type.value = st.filter === "head" ? "head" : "department"; }
    f.querySelectorAll("input,select,textarea").forEach(x => { if (x.type !== "hidden") x.disabled = ro; });
    sec.querySelector("#sSave").hidden = ro;
    sec.querySelector("#sDel").hidden = !(v && user.role === "menro");
    sec.querySelector("#sTitle").textContent = ro ? "Schedule (view only)" : v ? "Edit Schedule" : "Add Schedule";
    if (ro) msg.textContent = "Only the person who added this entry, or Sir JC, can change it.";
    modal.hidden = false; st.modal = true;
  }
  f.onsubmit = async e => {
    e.preventDefault();
    const r = Object.fromEntries(new FormData(f)), id = r.eventId; delete r.eventId;
    r.title = (r.title || "").trim();
    if (!r.title || !r.date) { msg.textContent = "Please enter the activity and the date."; return; }
    if (r.endTime && r.startTime && r.endTime <= r.startTime) { msg.textContent = "The end time must be after the start time."; return; }
    sec.querySelector("#sSave").disabled = true;
    try { await saveEvent(r, user, id || null); st.cur = r.date; close(); }
    catch (err) { msg.textContent = err.code === "permission-denied" ? "Your account is not allowed to do that." : "Could not save (" + (err.code || err.message) + ")."; sec.querySelector("#sSave").disabled = false; }
  };
  sec.querySelector("#sDel").onclick = async () => {
    if (!confirm("Delete this schedule entry? This cannot be undone.")) return;
    try { await deleteEvent(f.elements.eventId.value, user); close(); }
    catch (err) { msg.textContent = err.code === "permission-denied" ? "Your account is not allowed to do that." : "Could not delete (" + (err.code || err.message) + ")."; }
  };
  sec.onclick = e => {
    const g = s => e.target.closest(s);
    if (g("[data-close]")) return close();
    if (g("#sAdd")) return open(null);
    if (g("#sToday")) { st.cur = today(); return again(); }
    if (g("#sPrev") || g("#sNext")) {
      const n = g("#sPrev") ? -1 : 1;
      if (st.view === "week") st.cur = addDays(st.cur, 7 * n); else { const d = D(st.cur); d.setDate(1); d.setMonth(d.getMonth() + n); st.cur = iso(d); }
      return again();
    }
    let b;
    if ((b = g("[data-f]"))) { st.filter = b.dataset.f; return again(); }
    if ((b = g("[data-ev]"))) return open(b.dataset.ev);
    if ((b = g("[data-week]"))) { st.view = "week"; st.cur = b.dataset.week; return again(); }
    if ((b = g("[data-date]")) && canAddEvent(user)) return open(null, b.dataset.date);
  };
  sec.querySelector("#sView").onchange = e => { st.view = e.target.value; again(); };
  if (st.modal) { /* a redraw while the form is open is skipped by main.js (see hold) */ }
}

export const schedulePage = { id: "sched", label: "Schedule", render, hold: () => st.modal };
