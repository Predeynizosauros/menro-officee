// extras/feedback.js - Client satisfaction (the Sariaya CSM form): the counter screen (Jem), the public QR page, and the results page (Sir JC).
import { esc, fmtWhen, page } from "../core/ui.js";
import {
  SERVICES, CLIENT_TYPES, SEX, CC1, CC2, CC3, SQD, FACES, AGE_GROUPS, ageGroup,
  canRate, todayPH, submitFeedback, getFeedback, getComments, summarize, sqdStats, satisfiedPct, starsHtml, deleteFeedback
} from "../core/feedback.js";
import { errText } from "../core/images.js";

const addDays = (s, n) => { const d = new Date(s + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const fmtD = s => new Date(s + "T00:00:00Z").toLocaleDateString("en-PH", { timeZone: "UTC", year: "numeric", month: "short", day: "numeric" });
const say = err => (err && err.code ? errText(err) : (err && err.message) || "Hindi na-save.");
const ctLabel = id => (CLIENT_TYPES.find(c => c.id === id) || {}).t || "";
let sessionCount = 0;

// ---------------- Jem: the counter screen ----------------
function start(sec, { user }) {
  const can = canRate(user);
  page(sec, "Client feedback", "Let the client answer the Client Satisfaction Measurement (CSM) form on the screen. Only Sir JC can see the results and the contact details.",
    `<div class="card"><button type="button" class="btn" id="fbStart"${can ? "" : " disabled"}>Start the client rating screen</button>
      <p class="note">It fills the whole screen with the same questions as the paper CSM form, in 4 short steps (about the client, CC1 to CC3, SQD0 to SQD8, suggestions). After each client it says thank you and resets for the next one. Press Esc or "Staff: exit" to leave it.</p>
      <p class="note" id="fbCount"></p></div>`);
  const c = sec.querySelector("#fbCount"); if (sessionCount) c.textContent = "Ratings collected since you opened the app: " + sessionCount;
  sec.querySelector("#fbStart").onclick = () => { kiosk(user, n => { sessionCount = n; c.textContent = "Ratings collected since you opened the app: " + n; }); };
}
export const feedbackPage = { id: "fb", label: "Client feedback", render: start };

// the look of the kiosk steps (white cards, so they read well on any kiosk background)
const KCSS = `<style>
.kz{max-width:920px;margin:0 auto;padding:56px 16px 40px;color:#1d2b24;font-size:18px;text-align:left}
.kz-card{background:#fff;border-radius:18px;padding:22px 22px 26px;box-shadow:0 8px 30px rgba(0,0,0,.18)}
.kz h1{font-size:26px;margin:0 0 4px;line-height:1.25;color:#1d2b24}.kz-sub{margin:0 0 14px;color:#52625a;font-size:16px}
.kz h2{font-size:20px;margin:20px 0 8px;color:#1d2b24}.kz h2 small{font-weight:400;color:#52625a;font-size:15px}
.kz-prog{display:flex;gap:6px;margin:0 0 16px}.kz-prog i{flex:1;height:8px;border-radius:6px;background:#dfe6e1}.kz-prog i.on{background:#2f7d57}
.kz-opts{display:flex;flex-wrap:wrap;gap:10px}.kz-list{display:flex;flex-direction:column;gap:10px}
.kz-opt{border:2px solid #cfd8d2;background:#f7faf8;border-radius:14px;padding:14px 18px;font-size:18px;cursor:pointer;color:#1d2b24;text-align:left;font-family:inherit;line-height:1.3}
.kz-opt.on{border-color:#2f7d57;background:#e3f3ea;font-weight:700}.kz-opt:disabled{opacity:.5;cursor:not-allowed}
.kz-q{border:1px solid #dfe6e1;border-radius:14px;padding:14px;margin:0 0 12px}.kz-q p{margin:0 0 10px;font-size:18px;line-height:1.35}.kz-q p small{color:#52625a;font-size:15px}
.kz-faces{display:flex;gap:8px;flex-wrap:wrap}
.kz-face{flex:1;min-width:96px;border:2px solid #cfd8d2;background:#f7faf8;border-radius:14px;padding:8px 4px;cursor:pointer;text-align:center;font-family:inherit;color:#1d2b24}
.kz-face b{display:block;font-size:34px;font-weight:400;line-height:1.15}.kz-face span{display:block;font-size:12px;line-height:1.2;margin-top:4px}
.kz-face.on{border-color:#2f7d57;background:#e3f3ea}.kz-face.na{flex:0 0 auto;min-width:74px;display:flex;align-items:center;justify-content:center}
.kz-in{display:block;width:100%;border:2px solid #cfd8d2;border-radius:12px;padding:12px;font-size:18px;font-family:inherit;box-sizing:border-box;color:#1d2b24;background:#fff}
.kz-row{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;margin-top:16px}.kz-row label{display:block;font-size:15px;color:#52625a}.kz-row .kz-in{margin-top:4px}
.kz-nav{display:flex;gap:12px;justify-content:space-between;margin-top:22px}
.kz-btn{border:0;border-radius:14px;padding:16px 26px;font-size:20px;font-weight:700;cursor:pointer;background:#2f7d57;color:#fff;font-family:inherit}
.kz-btn.alt{background:#e8eeea;color:#1d2b24}.kz-btn:disabled{opacity:.45;cursor:not-allowed}
.kz-msg{min-height:22px;margin:10px 0 0;font-size:16px;color:#b3453a}.kz-hint{font-size:15px;color:#52625a;margin:6px 0 0}
</style>`;

// The rating screen. Used by Jem's counter (user = a staff account) and by the public QR page rate.html
// (opts.public = true: no staff exit button, no auto-reset, and the phone stays on the thank-you screen).
export function kiosk(user, onCount, opts = {}) {
  const PUB = !!opts.public;
  const el = document.createElement("div"); el.className = "kiosk"; el.style.cssText = "display:block;overflow-y:auto;";   // the form is long, so it must scroll
  document.body.appendChild(el); document.body.classList.add("tv-on");
  let s, step = 1, idle = 0, done = 0, count = sessionCount;
  const fresh = () => { step = 1; s = { clientType: "", sex: "", age: "", phone: "", region: "", service: "", cc1: 0, cc2: 0, cc3: 0, sqd: Array(SQD.length).fill(null), comment: "", email: "" }; };
  const OPTIONAL = ["sex", "service"];                        // a second tap on these takes the answer back
  const val = v => (isNaN(+v) ? v : +v);
  const opt = (f, id, t, hint) => `<button type="button" class="kz-opt" data-f="${f}" data-v="${esc(String(id))}">${esc(t)}${hint ? `<br><small style="font-weight:400;color:#52625a">${esc(hint)}</small>` : ""}</button>`;

  const ready = () => step === 1 ? !!s.clientType : step === 2 ? !!(s.cc1 && s.cc2 && s.cc3) : step === 3 ? s.sqd.every(v => v !== null) : true;
  const need = () => step === 1 ? "Piliin muna ang Uri ng Kliyente." : step === 2 ? "Sagutan ang CC1, CC2 at CC3." : "Sagutan ang lahat ng SQD (" + s.sqd.filter(v => v === null).length + " na lang).";
  const page1 = () => `<h1>Tungkol sa iyo</h1><p class="kz-sub">Petsa: ${esc(fmtD(todayPH()))}. Ang personal na impormasyon na iyong ibabahagi ay mananatiling kumpidensyal.</p>
    <h2>Uri ng Kliyente</h2><div class="kz-opts">${CLIENT_TYPES.map(c => opt("clientType", c.id, c.t)).join("")}</div>
    <h2>Kasarian <small>(opsyonal)</small></h2><div class="kz-opts">${SEX.map(c => opt("sex", c.id, c.t)).join("")}</div>
    <h2>Uri ng transaksyon o serbisyo <small>(opsyonal)</small></h2><div class="kz-opts">${SERVICES.map(v => opt("service", v, v)).join("")}</div>
    <div class="kz-row"><label>Edad<input class="kz-in" id="kAge" type="number" min="0" max="120" inputmode="numeric" value="${esc(s.age)}"></label>
      <label>Telepono<input class="kz-in" id="kPhone" type="tel" maxlength="30" value="${esc(s.phone)}"></label>
      <label>Rehiyon<input class="kz-in" id="kRegion" maxlength="100" value="${esc(s.region)}"></label></div>`;
  const page2 = () => `<h1>Citizen's Charter (CC)</h1><p class="kz-sub">Ang CC ay opisyal na dokumento na naglalaman ng mga serbisyo ng isang opisina, mga kinakailangang dokumento, kaukulang bayarin, at pangkabuuang oras ng pagproseso.</p>
    <h2>CC1 <small>Alin sa mga sumusunod ang naglalarawan sa iyong kaalaman sa CC?</small></h2><div class="kz-list">${CC1.map(o => opt("cc1", o.id, o.t, o.hint)).join("")}</div>
    <h2>CC2 <small>Kung alam ang CC (CC1: 1 hanggang 3), masasabi mo ba na ang CC ng napuntahang opisina ay...</small></h2><div class="kz-opts">${CC2.map(o => opt("cc2", o.id, o.t)).join("")}</div>
    <h2>CC3 <small>Kung alam ang CC (CC1: 1 hanggang 3), gaano nakatulong ang CC sa transaksyon mo?</small></h2><div class="kz-opts">${CC3.map(o => opt("cc3", o.id, o.t)).join("")}</div>`;
  const page3 = () => `<h1>Ang iyong karanasan</h1><p class="kz-sub">Para sa SQD0 hanggang SQD8, piliin ang mukha na pinakaangkop sa iyong sagot. Nasagot: <b id="kN">0 / ${SQD.length}</b></p>` +
    SQD.map((q, i) => `<div class="kz-q"><p><b>SQD${i}.</b> ${esc(q.t)}${q.note ? ` <small>${esc(q.note)}</small>` : ""}</p><div class="kz-faces">${
      FACES.map(f => `<button type="button" class="kz-face" data-sqd="${i}" data-v="${f.v}"><b>${f.e}</b><span>${esc(f.t)}</span></button>`).join("")}${
      q.na ? `<button type="button" class="kz-face na" data-sqd="${i}" data-v="0"><b style="font-size:20px">N/A</b></button>` : ""}</div></div>`).join("");
  const page4 = () => `<h1>Mga suhestiyon</h1><p class="kz-sub">Pareho itong opsyonal. Maaari mong laktawan.</p>
    <h2>Mga suhestiyon kung paano pa mapapabuti ang aming mga serbisyo</h2><textarea class="kz-in" id="kText" rows="4" maxlength="500">${esc(s.comment)}</textarea>
    <h2>Email address</h2><input class="kz-in" id="kEmail" type="email" maxlength="100" value="${esc(s.email)}">`;

  function render() {
    const body = [null, page1, page2, page3, page4][step]();
    el.innerHTML = KCSS + `${PUB ? "" : '<button type="button" class="kx" id="kExit">Staff: exit</button>'}<div class="kz"><div class="kz-card">
      <div class="kz-prog">${[1, 2, 3, 4].map(n => `<i class="${n <= step ? "on" : ""}"></i>`).join("")}</div>
      <p class="kz-sub" style="margin:0 0 6px">Hakbang ${step} ng 4</p>${body}
      <div class="kz-nav">${step > 1 ? '<button type="button" class="kz-btn alt" id="kBack">&larr; Bumalik</button>' : "<span></span>"}<button type="button" class="kz-btn" id="kNext">${step < 4 ? "Susunod &rarr;" : "Ipasa"}</button></div>
      <p class="kz-hint" id="kHint"></p><p class="kz-msg" id="kMsg" role="status"></p></div></div>`;
    el.scrollTop = 0; paint(); touch();
  }
  function paint() {
    el.querySelectorAll("[data-f]").forEach(b => { b.classList.toggle("on", s[b.dataset.f] === val(b.dataset.v)); if (b.dataset.f === "cc2" || b.dataset.f === "cc3") b.disabled = s.cc1 === 4; });
    el.querySelectorAll("[data-sqd]").forEach(b => b.classList.toggle("on", s.sqd[+b.dataset.sqd] === +b.dataset.v));
    const n = el.querySelector("#kN"); if (n) n.textContent = s.sqd.filter(v => v !== null).length + " / " + SQD.length;
    const nx = el.querySelector("#kNext"), ok = ready(); if (nx) nx.disabled = !ok;
    const h = el.querySelector("#kHint"); if (h) h.textContent = ok ? "" : need();
  }
  function thanks(again) {
    clearTimeout(idle);
    el.innerHTML = KCSS + `<div class="kbox kthx" style="margin:0 auto;padding:18vh 16px 0"><div class="kcheck">✓</div><h1>Salamat po!</h1><p class="ksub">${again ? "Nakapag-rate na po kayo ngayong araw. Maraming salamat!" : "Maraming salamat sa inyong feedback."}${PUB && !again ? " Maaari mo nang isara ang pahinang ito." : ""}</p></div>`;
    if (!PUB) done = setTimeout(() => { fresh(); render(); }, 4500);      // the counter screen resets for the next client; a phone stays on the thank-you
  }
  const touch = () => { if (PUB) return; clearTimeout(idle); idle = setTimeout(() => { if (s.clientType || s.cc1 || s.sqd.some(v => v !== null)) { fresh(); render(); } }, 180000); };   // an unfinished form on the counter resets after 3 minutes
  el.onclick = async e => {
    touch();
    const b = e.target.closest("button"); if (!b || b.disabled) return;
    if (b.id === "kExit") return close();
    if (b.dataset.f) {
      const k = b.dataset.f, v = val(b.dataset.v);
      s[k] = OPTIONAL.includes(k) && s[k] === v ? "" : v;
      if (k === "cc1") { if (v === 4) { s.cc2 = 5; s.cc3 = 4; } else if (s.cc2 === 5 && s.cc3 === 4) { s.cc2 = 0; s.cc3 = 0; } }   // "I do not know the CC": CC2 and CC3 are N/A
      return paint();
    }
    if (b.dataset.sqd !== undefined) { s.sqd[+b.dataset.sqd] = +b.dataset.v; return paint(); }
    if (b.id === "kBack") { step--; return render(); }
    if (b.id === "kNext") {
      if (!ready()) return;
      if (step < 4) { step++; return render(); }
      b.disabled = true; el.querySelector("#kMsg").textContent = "Ipinapasa...";
      try { await submitFeedback(s, user); count++; onCount(count); thanks(); }
      catch (err) { el.querySelector("#kMsg").textContent = PUB && err && err.code ? "Hindi na-save. Pakisubukang muli mamaya." : say(err); b.disabled = false; }
    }
  };
  el.oninput = e => {
    const k = { kAge: "age", kPhone: "phone", kRegion: "region", kText: "comment", kEmail: "email" }[e.target.id];
    if (k) { s[k] = e.target.value; touch(); }
  };
  const onKey = e => { if (e.key === "Escape") close(); };
  if (!PUB) document.addEventListener("keydown", onKey);
  function close() { clearTimeout(idle); clearTimeout(done); document.removeEventListener("keydown", onKey); el.remove(); document.body.classList.remove("tv-on"); try { if (document.fullscreenElement) document.exitFullscreen(); } catch (e) {} }
  fresh(); render();
  if (PUB && opts.alreadyRated) thanks(true);
  if (!PUB) try { const p = el.requestFullscreen && el.requestFullscreen(); if (p && p.catch) p.catch(() => {}); } catch (e) {}
}

// ---------------- QR code (made in the browser, from the address the app is opened on) ----------------
function loadQr() {
  return window.qrcode ? Promise.resolve() : new Promise((ok, no) => {
    const s = document.createElement("script");
    s.src = "https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js";
    s.onload = ok; s.onerror = () => no(new Error("Could not load the QR maker. Check the internet."));
    document.head.appendChild(s);
  });
}
async function drawQr(box, url) {
  try {
    await loadQr();
    const qr = window.qrcode(0, "M"); qr.addData(url); qr.make();
    const n = qr.getModuleCount(), m = 4; let d = "";
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + m} ${r + m}h1v1h-1z`;
    box.innerHTML = `<svg viewBox="0 0 ${n + 2 * m} ${n + 2 * m}" width="100%" height="100%" role="img" aria-label="QR code" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
  } catch (err) { box.innerHTML = `<p class="empty">${esc(err.message)}</p>`; }
}

// the newest ratings, each with a Delete button (for fake or test ratings)
function manageHtml(list, priv) {
  const rows = [...list].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 40);
  return `<div class="card noprint"><h3>Manage ratings</h3><p class="note" style="margin:0 0 10px">The newest ${rows.length} rating${rows.length === 1 ? "" : "s"} in this period. If you see a fake or test rating, delete it here. Deleting cannot be undone.</p><div class="tablewrap"><table><thead><tr><th>When</th><th>From</th><th>Stars</th><th>Service</th><th>Suggestion</th><th></th></tr></thead><tbody>${rows.map(x => {
    const c = priv.get(x.id) || {}, t = c.text || "";
    return `<tr><td>${fmtWhen(x.createdAt)}</td><td>${x.createdBy === "QR" ? "QR code" : "Counter"}</td><td>${starsHtml(typeof x.avg === "number" && x.avg > 0 ? x.avg : x.overall)}</td><td>${esc(x.service || "-")}</td><td>${esc(t.length > 60 ? t.slice(0, 60) + "…" : t) || "-"}</td><td><button type="button" class="del" data-del="${esc(x.id)}">Delete</button></td></tr>`;
  }).join("")}</tbody></table></div></div>`;
}

// ---------------- Sir JC: the results ----------------
const R = { from: "", to: "", service: "all", client: "all" };
function quick(w) {
  const t = todayPH(), m = t.slice(0, 7);
  if (w === "week") { const d = new Date(t + "T00:00:00Z"); R.from = addDays(t, -((d.getUTCDay() + 6) % 7)); R.to = t; }          // Monday to today
  else if (w === "month") { R.from = m + "-01"; R.to = t; }
  else if (w === "last") { const d = new Date(m + "-01T00:00:00Z"); d.setUTCDate(0); R.to = d.toISOString().slice(0, 10); R.from = R.to.slice(0, 7) + "-01"; }
  else { R.from = "2020-01-01"; R.to = t; }
}
const barRow = (label, pct, right, cols) => `<div class="bar" style="grid-template-columns:${cols || "minmax(170px,260px) minmax(0,1fr) 120px"}"><span class="lbl">${label}</span><div class="track"><i style="width:${Math.max(0, Math.min(100, pct)).toFixed(1)}%"></i></div><b>${right}</b></div>`;
function results(sec, { user }) {
  if (!R.from) quick("month");
  sec.id = "letter";                                          // the print rules in style.css look for this id
  sec.innerHTML = `<h2 class="noprint">Client satisfaction</h2><div class="noprint card"><div class="dctl" style="margin-top:0"><label>From<input type="date" id="rFrom" value="${R.from}"></label><label>To<input type="date" id="rTo" value="${R.to}"></label>
    <label>Service<select id="rSvc"><option value="all">All services</option>${SERVICES.map(v => `<option${R.service === v ? " selected" : ""}>${v}</option>`).join("")}</select></label>
    <label>Client type<select id="rCli"><option value="all">All clients</option>${CLIENT_TYPES.map(c => `<option value="${c.id}"${R.client === c.id ? " selected" : ""}>${esc(c.t)}</option>`).join("")}</select></label></div>
    <div class="dctl"><button type="button" class="btn alt" data-q="week">This week</button><button type="button" class="btn alt" data-q="month">This month</button><button type="button" class="btn alt" data-q="last">Last month</button><button type="button" class="btn alt" data-q="all">All time</button><button type="button" class="btn" id="rPrint">Print</button></div></div>
    <div class="card qrposter" id="qrCard"><h3 class="noprint">QR code for clients</h3><div class="qr-body"><div class="qr-img" id="qrImg"></div><div class="qr-txt"><div class="qr-head">I-rate ang aming serbisyo</div><div class="qr-en">Rate our service</div><p class="qr-how">I-scan gamit ang camera ng inyong cellphone.<br>Scan with your phone’s camera.</p><p class="qr-org">MENRO Sariaya, Quezon</p><p class="qr-url" id="qrUrl"></p><p class="note noprint" id="qrWarn"></p><button type="button" class="btn noprint" id="qrPrint">Print QR poster</button></div></div></div>
    <div id="rOut"><p class="empty">Loading...</p></div>`;
  const q = s => sec.querySelector(s);
  const rateUrl = location.origin + location.pathname.replace(/[^/]*$/, "") + "rate.html";
  q("#qrUrl").textContent = rateUrl;
  if (/^(localhost|127\.|192\.168\.|10\.)/.test(location.hostname)) q("#qrWarn").textContent = "This is a test address. Open the app on its real web address before printing the QR.";
  drawQr(q("#qrImg"), rateUrl);
  q("#qrPrint").onclick = () => {
    document.body.classList.add("qr-print");
    const off = () => { document.body.classList.remove("qr-print"); window.removeEventListener("afterprint", off); };
    window.addEventListener("afterprint", off);
    window.print();
  };
  async function load() {
    const out = q("#rOut");
    if (!R.from || !R.to || R.from > R.to) { out.innerHTML = '<p class="empty">Please choose a valid period.</p>'; return; }
    out.innerHTML = '<p class="empty">Loading...</p>';
    try {
      const [all, comments] = await Promise.all([getFeedback(R.from, R.to), getComments(R.from, R.to)]);
      const priv = new Map(comments.map(c => [c.id, c]));
      const byClient = all.filter(x => R.client === "all" || x.clientType === R.client);
      const list = byClient.filter(x => R.service === "all" || x.service === R.service);
      const t = summarize(list), max = Math.max(1, ...t.dist), csm = list.filter(x => x.sqd), st = sqdStats(csm), pct = satisfiedPct(list);
      const tally = (key, opts) => opts.map(o => ({ t: o.t, n: csm.filter(x => x[key] === o.id).length }));
      const tbl = (title, rows) => `<div style="margin:0 0 14px"><h4 style="margin:0 0 6px">${title}</h4><div class="tablewrap"><table><thead><tr><th>Sagot</th><th>Bilang</th><th>%</th></tr></thead><tbody>${rows.map(r => `<tr><td>${esc(r.t)}</td><td>${r.n}</td><td>${csm.length ? Math.round(r.n / csm.length * 100) : 0}%</td></tr>`).join("")}</tbody></table></div></div>`;
      const count = (arr, f, keys) => keys.map(k => ({ t: k.t, n: arr.filter(x => f(x) === k.id).length }));
      const sexes = list.map(x => priv.get(x.id)).filter(Boolean), ages = sexes.filter(c => Number.isInteger(c.age));
      const bySvc = SERVICES.map(v => { const l = byClient.filter(x => x.service === v); return { v, n: l.length, avg: summarize(l).overall }; }).filter(r => r.n);
      const withText = list.map(x => ({ x, c: priv.get(x.id) })).filter(r => r.c && (r.c.text || r.c.email || r.c.phone)).sort((a, b) => String(b.x.createdAt).localeCompare(String(a.x.createdAt))).slice(0, 30);
      out.innerHTML = `<p class="pt">Client satisfaction: ${fmtD(R.from)} to ${fmtD(R.to)}${R.service !== "all" ? " (" + esc(R.service) + ")" : ""}${R.client !== "all" ? " (" + esc(ctLabel(R.client)) + ")" : ""}</p>` + (t.n ? `
        <div class="card"><div class="sat"><div class="satbig"><b>${t.overall.toFixed(1)}</b><span>out of 5</span>${starsHtml(t.overall)}<small>${t.n} response${t.n === 1 ? "" : "s"}${csm.length ? ` &middot; ${Math.round(pct)}% sumasangayon o labis na sumasangayon` : ""}</small></div>
          <div class="satdist">${t.dist.map((n, i) => `<div class="bar"><span class="lbl">${5 - i} ★</span><div class="track"><i style="width:${n / max * 100}%"></i></div><b>${n}</b></div>`).join("")}</div></div></div>
        ${csm.length ? `<div class="card"><h3>Mga tanong (SQD0 hanggang SQD8)</h3><p class="note" style="margin:0 0 10px">Average ng 1 hanggang 5 (5 = labis na sumasangayon) at ang % na sumasangayon o labis na sumasangayon. ${csm.length} ang sumagot sa bagong CSM form.</p>${
          SQD.map((qq, i) => st[i].n ? barRow("SQD" + i + " " + esc(qq.short), st[i].avg / 5 * 100, st[i].avg.toFixed(1) + " &middot; " + Math.round(st[i].agree) + "%") : barRow("SQD" + i + " " + esc(qq.short), 0, "N/A")).join("")}</div>
        <div class="card"><h3>Citizen's Charter (CC)</h3>${tbl("CC1 Kaalaman sa CC", tally("cc1", CC1))}${tbl("CC2 Kung madaling makita ang CC", tally("cc2", CC2))}${tbl("CC3 Kung nakatulong ang CC", tally("cc3", CC3))}</div>` : ""}
        ${t.courtesy || t.speed || t.clarity ? `<div class="card"><h3>Mas lumang rating (bago ang CSM form)</h3>${[["Courtesy of staff", t.courtesy], ["Speed of service", t.speed], ["Clarity of information", t.clarity]].map(([n, v]) => barRow(n, v / 5 * 100, v ? v.toFixed(1) : "not rated", "minmax(150px,200px) minmax(0,1fr) 70px")).join("")}</div>` : ""}
        ${csm.length ? `<div class="card"><h3>Sino ang sumagot</h3><div class="tablewrap"><table><thead><tr><th>Uri ng Kliyente</th><th>Bilang</th></tr></thead><tbody>${count(list, x => x.clientType, CLIENT_TYPES.map(c => ({ id: c.id, t: c.t }))).map(r => `<tr><td>${esc(r.t)}</td><td>${r.n}</td></tr>`).join("")}</tbody></table></div>
          <div class="tablewrap" style="margin-top:12px"><table><thead><tr><th>Kasarian</th><th>Bilang</th><th>Edad</th><th>Bilang</th></tr></thead><tbody>${(() => { const sx = count(sexes, c => c.sex, SEX), ag = AGE_GROUPS.map(g => ({ t: g, n: ages.filter(c => ageGroup(c.age) === g).length })), rows = Math.max(sx.length, ag.length); return Array.from({ length: rows }, (_, i) => `<tr><td>${sx[i] ? esc(sx[i].t) : ""}</td><td>${sx[i] ? sx[i].n : ""}</td><td>${ag[i] ? esc(ag[i].t) : ""}</td><td>${ag[i] ? ag[i].n : ""}</td></tr>`).join(""); })()}</tbody></table></div></div>` : ""}
        ${bySvc.length ? `<div class="card"><h3>By service (whole period)</h3><div class="tablewrap"><table><thead><tr><th>Service</th><th>Responses</th><th>Average</th></tr></thead><tbody>${bySvc.map(r => `<tr><td>${esc(r.v)}</td><td>${r.n}</td><td>${r.avg.toFixed(1)} ${starsHtml(r.avg)}</td></tr>`).join("")}</tbody></table></div></div>` : ""}
        <div class="card"><h3>Mga suhestiyon</h3>${withText.length ? withText.map(({ x, c }) => `<div class="cmt">${starsHtml(typeof x.avg === "number" && x.avg > 0 ? x.avg : x.overall)} <small>${fmtWhen(x.createdAt)}${x.service ? " &middot; " + esc(x.service) : ""}${x.clientType ? " &middot; " + esc(ctLabel(x.clientType)) : ""}</small><p>${c.text ? esc(c.text) : "<i>(walang suhestiyon)</i>"}</p>${c.email || c.phone ? `<small class="noprint">${[c.email, c.phone].filter(Boolean).map(esc).join(" &middot; ")}</small>` : ""}</div>`).join("") : '<p class="empty">No suggestions in this period.</p>'}</div>${manageHtml(list, priv)}` : '<p class="empty">No ratings in this period yet.</p>');
    } catch (err) { out.innerHTML = `<p class="empty">Could not load (${esc(errText(err))}).</p>`; }
  }
  q("#rFrom").onchange = e => { R.from = e.target.value; load(); };
  q("#rTo").onchange = e => { R.to = e.target.value; load(); };
  q("#rSvc").onchange = e => { R.service = e.target.value; load(); };
  q("#rCli").onchange = e => { R.client = e.target.value; load(); };
  sec.addEventListener("click", e => { const b = e.target.closest("[data-q]"); if (b) { quick(b.dataset.q); q("#rFrom").value = R.from; q("#rTo").value = R.to; load(); } });
  sec.addEventListener("click", async e => {
    const b = e.target.closest("[data-del]"); if (!b) return;
    if (!confirm("Delete this rating? This cannot be undone.")) return;
    b.disabled = true;
    try { await deleteFeedback(b.dataset.del, user); load(); }
    catch (err) { b.disabled = false; alert(say(err)); }
  });
  q("#rPrint").onclick = () => window.print();
  load();
}
export const satisfactionPage = { id: "sat", label: "Client satisfaction", render: results, hold: () => true };