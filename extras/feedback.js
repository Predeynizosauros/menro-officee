// extras/feedback.js - Client feedback: the counter screen (Jem) and the results page (Sir JC).
import { esc, fmtWhen, page } from "../core/ui.js";
import { SERVICES, ASPECTS, LABELS, canRate, todayPH, submitFeedback, getFeedback, getComments, summarize, starsHtml } from "../core/feedback.js";
import { errText } from "../core/images.js";

const addDays = (s, n) => { const d = new Date(s + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const fmtD = s => new Date(s + "T00:00:00Z").toLocaleDateString("en-PH", { timeZone: "UTC", year: "numeric", month: "short", day: "numeric" });
let sessionCount = 0;

// ---------------- Jem: the counter screen ----------------
function start(sec, { user }) {
  const can = canRate(user);
  page(sec, "Client feedback", "Let the client rate our service with stars. It is anonymous, and only Sir JC can see the results.",
    `<div class="card"><button type="button" class="btn" id="fbStart"${can ? "" : " disabled"}>Start the client rating screen</button>
      <p class="note">It fills the whole screen with big stars for the client to tap. After each rating it says thank you and resets for the next client. Press Esc or "Staff: exit" to leave it.</p>
      <p class="note" id="fbCount"></p></div>`);
  const c = sec.querySelector("#fbCount"); if (sessionCount) c.textContent = "Ratings collected since you opened the app: " + sessionCount;
  sec.querySelector("#fbStart").onclick = () => { kiosk(user, n => { sessionCount = n; c.textContent = "Ratings collected since you opened the app: " + n; }); };
}
export const feedbackPage = { id: "fb", label: "Client feedback", render: start };

function kiosk(user, onCount) {
  const el = document.createElement("div"); el.className = "kiosk";
  document.body.appendChild(el); document.body.classList.add("tv-on");
  let s, idle = 0, done = 0, count = sessionCount;
  const fresh = () => { s = { overall: 0, courtesy: 0, speed: 0, clarity: 0, service: "", comment: "" }; };
  const stars = (k, big) => `<div class="kst${big ? " big" : ""}" data-k="${k}">${[1, 2, 3, 4, 5].map(n => `<button type="button" data-v="${n}" aria-label="${n} star${n > 1 ? "s" : ""}">★</button>`).join("")}</div>`;
  const paint = () => {
    el.querySelectorAll(".kst").forEach(g => g.querySelectorAll("button").forEach(b => b.classList.toggle("on", +b.dataset.v <= s[g.dataset.k])));
    const lab = el.querySelector("#kLab"); if (lab) lab.textContent = LABELS[s.overall] || "Tap a star";
    const go = el.querySelector("#kGo"); if (go) go.disabled = !s.overall;
    el.querySelectorAll("[data-svc]").forEach(b => b.classList.toggle("on", b.dataset.svc === s.service));
  };
  function form() {
    fresh();
    el.innerHTML = `<button type="button" class="kx" id="kExit">Staff: exit</button><div class="kbox">
      <h1>How satisfied are you with our service?</h1><p class="ksub">Gaano po kayo nasiyahan sa aming serbisyo?</p>
      ${stars("overall", true)}<p class="klab" id="kLab">Tap a star</p>
      <details class="kmore"><summary>Tell us more (optional)</summary>
        ${ASPECTS.map(a => `<div class="krow"><span>${a.t}</span>${stars(a.k)}</div>`).join("")}
        <div class="ksvc"><span>What did you come for?</span>${SERVICES.map(v => `<button type="button" data-svc="${v}">${v}</button>`).join("")}</div>
        <textarea id="kText" rows="3" maxlength="500" placeholder="Any comment? (optional)"></textarea></details>
      <button type="button" class="kgo" id="kGo" disabled>Submit</button><p class="kmsg" id="kMsg" role="status"></p></div>`;
    paint(); touch();
  }
  function thanks() {
    el.innerHTML = `<div class="kbox kthx"><div class="kcheck">✓</div><h1>Thank you!</h1><p class="ksub">Salamat po sa inyong feedback.</p></div>`;
    done = setTimeout(form, 4000);
  }
  const touch = () => { clearTimeout(idle); idle = setTimeout(() => { if (s.overall || s.comment) form(); }, 90000); };   // an unfinished rating resets after 90 seconds
  el.onclick = async e => {
    touch();
    const b = e.target.closest("button"); if (!b) return;
    if (b.id === "kExit") return close();
    const g = b.closest(".kst"); if (g) { s[g.dataset.k] = s[g.dataset.k] === +b.dataset.v && g.dataset.k !== "overall" ? 0 : +b.dataset.v; return paint(); }
    if (b.dataset.svc) { s.service = s.service === b.dataset.svc ? "" : b.dataset.svc; return paint(); }
    if (b.id === "kGo") {
      s.comment = (el.querySelector("#kText") || {}).value || "";
      b.disabled = true; el.querySelector("#kMsg").textContent = "Sending...";
      try { await submitFeedback(s, user); count++; onCount(count); thanks(); }
      catch (err) { el.querySelector("#kMsg").textContent = errText(err); b.disabled = false; }
    }
  };
  el.oninput = e => { if (e.target.id === "kText") { s.comment = e.target.value; touch(); } };
  const onKey = e => { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", onKey);
  function close() { clearTimeout(idle); clearTimeout(done); document.removeEventListener("keydown", onKey); el.remove(); document.body.classList.remove("tv-on"); try { if (document.fullscreenElement) document.exitFullscreen(); } catch (e) {} }
  form();
  try { const p = el.requestFullscreen && el.requestFullscreen(); if (p && p.catch) p.catch(() => {}); } catch (e) {}
}

// ---------------- Sir JC: the results ----------------
const R = { from: "", to: "", service: "all" };
function quick(w) {
  const t = todayPH(), m = t.slice(0, 7);
  if (w === "week") { const d = new Date(t + "T00:00:00Z"); R.from = addDays(t, -((d.getUTCDay() + 6) % 7)); R.to = t; }          // Monday to today
  else if (w === "month") { R.from = m + "-01"; R.to = t; }
  else if (w === "last") { const d = new Date(m + "-01T00:00:00Z"); d.setUTCDate(0); R.to = d.toISOString().slice(0, 10); R.from = R.to.slice(0, 7) + "-01"; }
  else { R.from = "2020-01-01"; R.to = t; }
}
function results(sec, { user }) {
  if (!R.from) quick("month");
  sec.id = "letter";                                          // the print rules in style.css look for this id
  sec.innerHTML = `<h2 class="noprint">Client satisfaction</h2><div class="noprint card"><div class="dctl" style="margin-top:0"><label>From<input type="date" id="rFrom" value="${R.from}"></label><label>To<input type="date" id="rTo" value="${R.to}"></label>
    <label>Service<select id="rSvc"><option value="all">All services</option>${SERVICES.map(v => `<option${R.service === v ? " selected" : ""}>${v}</option>`).join("")}</select></label></div>
    <div class="dctl"><button type="button" class="btn alt" data-q="week">This week</button><button type="button" class="btn alt" data-q="month">This month</button><button type="button" class="btn alt" data-q="last">Last month</button><button type="button" class="btn alt" data-q="all">All time</button><button type="button" class="btn" id="rPrint">Print</button></div></div><div id="rOut"><p class="empty">Loading...</p></div>`;
  const q = s => sec.querySelector(s);
  async function load() {
    const out = q("#rOut");
    if (!R.from || !R.to || R.from > R.to) { out.innerHTML = '<p class="empty">Please choose a valid period.</p>'; return; }
    out.innerHTML = '<p class="empty">Loading...</p>';
    try {
      const [all, comments] = await Promise.all([getFeedback(R.from, R.to), getComments(R.from, R.to)]);
      const list = all.filter(x => R.service === "all" || x.service === R.service), t = summarize(list), max = Math.max(1, ...t.dist);
      const withText = list.map(x => ({ x, c: comments.find(c => c.id === x.id) })).filter(r => r.c).sort((a, b) => String(b.x.createdAt).localeCompare(String(a.x.createdAt))).slice(0, 30);
      const bySvc = SERVICES.map(v => { const l = all.filter(x => x.service === v); return { v, n: l.length, avg: summarize(l).overall }; }).filter(r => r.n);
      out.innerHTML = `<p class="pt">Client satisfaction: ${fmtD(R.from)} to ${fmtD(R.to)}${R.service !== "all" ? " (" + R.service + ")" : ""}</p>` + (t.n ? `
        <div class="card"><div class="sat"><div class="satbig"><b>${t.overall.toFixed(1)}</b><span>out of 5</span>${starsHtml(t.overall)}<small>${t.n} response${t.n === 1 ? "" : "s"}</small></div>
          <div class="satdist">${t.dist.map((n, i) => `<div class="bar"><span class="lbl">${5 - i} ★</span><div class="track"><i style="width:${n / max * 100}%"></i></div><b>${n}</b></div>`).join("")}</div></div></div>
        <div class="card"><h3>By question</h3>${ASPECTS.map(a => t[a.k] ? `<div class="bar" style="grid-template-columns:minmax(150px,200px) minmax(0,1fr) 50px"><span class="lbl">${a.t}</span><div class="track"><i style="width:${t[a.k] / 5 * 100}%"></i></div><b>${t[a.k].toFixed(1)}</b></div>` : `<div class="bar" style="grid-template-columns:minmax(150px,200px) 1fr"><span class="lbl">${a.t}</span><span class="note">not rated</span></div>`).join("")}</div>
        ${bySvc.length ? `<div class="card"><h3>By service (whole period)</h3><div class="tablewrap"><table><thead><tr><th>Service</th><th>Responses</th><th>Average</th></tr></thead><tbody>${bySvc.map(r => `<tr><td>${r.v}</td><td>${r.n}</td><td>${r.avg.toFixed(1)} ${starsHtml(r.avg)}</td></tr>`).join("")}</tbody></table></div></div>` : ""}
        <div class="card"><h3>Comments</h3>${withText.length ? withText.map(({ x, c }) => `<div class="cmt">${starsHtml(x.overall)} <small>${fmtWhen(x.createdAt)}${x.service ? " &middot; " + esc(x.service) : ""}</small><p>${esc(c.text)}</p></div>`).join("") : '<p class="empty">No comments in this period.</p>'}</div>` : '<p class="empty">No ratings in this period yet.</p>');
    } catch (err) { out.innerHTML = `<p class="empty">Could not load (${esc(errText(err))}).</p>`; }
  }
  q("#rFrom").onchange = e => { R.from = e.target.value; load(); };
  q("#rTo").onchange = e => { R.to = e.target.value; load(); };
  q("#rSvc").onchange = e => { R.service = e.target.value; load(); };
  sec.addEventListener("click", e => { const b = e.target.closest("[data-q]"); if (b) { quick(b.dataset.q); q("#rFrom").value = R.from; q("#rTo").value = R.to; load(); } });
  q("#rPrint").onclick = () => window.print();
  load();
}
export const satisfactionPage = { id: "sat", label: "Client satisfaction", render: results, hold: () => true };