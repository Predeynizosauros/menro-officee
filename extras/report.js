// extras/report.js - the Activity Report (page 1) with Photo Documentation pages after it, 4 photos per page.
import { esc } from "../core/ui.js";
import { saveDocument, loadPhotos, savePhoto, deletePhoto, defaultSigs, legacySigs, normSigs } from "../core/documents.js";
import { setStatus } from "../core/letters.js";
import { compressImage, errText } from "../core/images.js";
import { takePhoto } from "../core/camera.js";
import { sigEditor, sigsReportHtml } from "./signatories.js";

const MAX_PHOTOS = 20;
const PAPERS = {                                  // width and height in mm
  short: { label: "Short (8.5 x 11 in)", w: 215.9, h: 279.4 },
  a4: { label: "A4 (210 x 297 mm)", w: 210, h: 297 },
  long: { label: "Long (8.5 x 13 in)", w: 215.9, h: 330.2 }
};
const MENRO_NAME = "Municipal Environment and Natural Resources Office (MENRO)";
const SUGGEST = ["Sariaya Public Information Office (SPIO)", "the 512th PCGA Squadron CGADSTL", "Bantay Dagat", "Barangay officials"];
const BODY2 = "The sea turtles were assessed to be in good condition and were safely returned to their natural marine habitat following proper handling and safety protocols.";
const FONT_SIZES = [11, 12, 13, 14, 16];          // text size choices (pt)
const MM = 96 / 25.4;                             // CSS pixels per millimeter
let cur = null;

// the dashed outline only shows on screen while you hover or drag. It never prints.
const DRAG_CSS = `#letter .rpages [data-drag]{cursor:move;touch-action:none;outline:1px dashed transparent;outline-offset:1mm}
#letter .rpages [data-drag]:hover,#letter .rpages [data-drag].dragging{outline-color:#2f7d57}
@media print{#letter .rpages [data-drag]{outline:none!important}}`;

const blank = () => ({ id: null, letterId: "", loaded: true, photos: [], removed: [],
  data: { count: "", species: "Olive Ridley sea turtles", scientific: "Lepidochelys olivacea", location: "", date: "", partners: [], body2: BODY2, photos: [], sigs: defaultSigs("report") } });
export const startReport = (letter, prefill) => { cur = blank(); if (letter) cur.letterId = letter.id; if (prefill) Object.assign(cur.data, prefill); };
export const openReport = d => {
  cur = { id: d.id, letterId: d.letterId || "", loaded: false, photos: [], removed: [], data: JSON.parse(JSON.stringify(d.data || {})) };
  cur.data.partners = cur.data.partners || []; cur.data.photos = cur.data.photos || [];
  cur.data.sigs = cur.data.sigs ? normSigs(cur.data.sigs) : legacySigs("report", cur.data);        // an older report keeps the signature it always had
};

const ones = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const tens = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const words = n => n < 20 ? ones[n] : n < 100 ? tens[Math.floor(n / 10)] + (n % 10 ? "-" + ones[n % 10] : "")
  : n < 1000 ? ones[Math.floor(n / 100)] + " hundred" + (n % 100 ? " " + words(n % 100) : "")
  : words(Math.floor(n / 1000)) + " thousand" + (n % 1000 ? " " + words(n % 1000) : "");

// where the signatures / footer were moved to ({ x, y } in mm, from their normal place)
const posStyle = p => (p && (p.x || p.y)) ? `position:relative;left:${p.x}mm;top:${p.y}mm;` : "";

// fs = text size in pt (only the first page uses it). The footer can be dragged; its position is the same on every page.
const pageHtml = (inner, fs) => `<div class="rpage"><img class="rh" src="assets/report-header.png" alt="" onerror="this.style.visibility='hidden'"><div class="rmain"${fs ? ` style="font-size:${fs}pt"` : ""}>${inner}</div><img class="rf" data-drag="foot" draggable="false" style="${posStyle(cur.data.footPos)}" src="assets/report-footer.png" alt="" onerror="this.style.visibility='hidden'"></div>`;

function pagesHtml() {
  const d = cur.data, blankSp = '<span class="blank">________</span>', b = x => `<b>${x ? esc(x) : blankSp}</b>`;
  const fs = Number(d.fs) || 12;
  const n = parseInt(d.count, 10), cnt = n > 0 ? words(n) + " (" + n + ")" : "";
  const list = [MENRO_NAME, ...(d.partners || []).map(x => x.trim()).filter(Boolean)];
  const who = list.length === 1 ? b(list[0]) : list.length === 2 ? b(list[0]) + " and " + b(list[1]) : list.slice(0, -1).map(b).join(", ") + ", and " + b(list[list.length - 1]);
  const date = d.date ? new Date(d.date + "T00:00").toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }) : "";
  const paras = String(d.body2 || "").split(/\n\s*\n/).map(x => x.trim()).filter(Boolean).map(x => `<p>${esc(x).replace(/\n/g, "<br>")}</p>`).join("");
  let out = pageHtml(`<h1 class="rt">Activity Report</h1><div class="rbody"><p>A total of <b>${cnt ? esc(cnt) : blankSp} ${d.species ? esc(d.species) : ""}${d.scientific ? ` (<i>${esc(d.scientific)}</i>)` : ""}</b> were successfully released at ${b(d.location)} on ${b(date)} through the joint efforts of the ${who}.</p>${paras}</div>
    <div data-drag="sig" draggable="false" style="margin-top:auto;${posStyle(d.sigPos)}">${sigsReportHtml(d.sigs)}</div>`, fs);
  for (let i = 0; i < cur.photos.length; i += 4) {
    const cells = [0, 1, 2, 3].map(k => { const p = cur.photos[i + k]; return p ? `<figure><div class="rph"><img src="${p.data}" alt="" style="width:${p.size || 100}%;height:${p.size || 100}%;object-fit:${p.fit === "contain" ? "contain;border:0" : "cover"}"></div><figcaption>${esc(p.caption || "")}</figcaption></figure>` : '<figure class="empty"></figure>'; }).join("");
    out += pageHtml(`<h2 class="rt2">Photo Documentation</h2><div class="rgrid">${cells}</div>`);
  }
  return out;
}

// Drag the signatures or the footer with the mouse (or a finger). The position is saved with the report, in mm.
function wireDrag(box) {
  box.onpointerdown = e => {
    const el = e.target.closest("[data-drag]"); if (!el) return;
    e.preventDefault();
    const key = el.dataset.drag === "foot" ? "footPos" : "sigPos";
    const start = { x: e.clientX, y: e.clientY }, base = { x: 0, y: 0, ...(cur.data[key] || {}) };
    const all = () => (key === "footPos" ? box.querySelectorAll('[data-drag="foot"]') : [el]);     // the footer moves on every page together
    const clamp = (v, m) => Math.max(-m, Math.min(m, v));
    el.setPointerCapture(e.pointerId); el.classList.add("dragging");
    const move = ev => {
      const x = clamp(Math.round((base.x + (ev.clientX - start.x) / MM) * 2) / 2, 150);           // steps of 0.5 mm
      const y = clamp(Math.round((base.y + (ev.clientY - start.y) / MM) * 2) / 2, 200);
      cur.data[key] = { x, y };
      all().forEach(n => { n.style.position = "relative"; n.style.left = x + "mm"; n.style.top = y + "mm"; });
    };
    const up = () => {
      el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up);
      el.classList.remove("dragging");
    };
    el.addEventListener("pointermove", move); el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
  };
}

function render(sec, { user, letters, go }) {
  if (!cur) cur = blank();
  sec.id = "letter";                                           // the print rules in style.css look for this id
  if (!document.getElementById("dragcss")) { const s = document.createElement("style"); s.id = "dragcss"; s.textContent = DRAG_CSS; document.head.appendChild(s); }
  const d = cur.data, v = k => esc(d[k] || "");
  const linkable = letters.filter(l => l.status !== "Archive" || l.id === cur.letterId);
  sec.innerHTML = `<h2 class="noprint">Activity report</h2>
  <div class="letter-wrap"><div class="card noprint">
    <h3>Linked letter</h3>
    <label class="fl1">Is this for an incoming letter?<select data-link><option value="">(not linked)</option>${linkable.map(l => `<option value="${esc(l.id)}"${l.id === cur.letterId ? " selected" : ""}>${esc(l.subject)} - ${esc(l.from)}</option>`).join("")}</select></label>
        <h3>Paper size</h3>
    <label class="fl1">Size for the report and printing<select data-k="paper">${Object.entries(PAPERS).map(([k, p]) => `<option value="${k}"${(d.paper || "short") === k ? " selected" : ""}>${esc(p.label)}</option>`).join("")}</select></label>
    <label class="fl1">Text size (paragraphs and signatures)<select data-k="fs">${FONT_SIZES.map(n => `<option value="${n}"${String(d.fs || 12) === String(n) ? " selected" : ""}>${n} pt${n === 12 ? " (normal)" : ""}</option>`).join("")}</select></label>
    <h3>What happened</h3>
    <div class="formrow"><label class="fl1">How many?<input data-k="count" type="number" min="1" value="${v("count")}"></label><label class="fl1">Date<input data-k="date" type="date" value="${v("date")}"></label></div>
    <label class="fl1">What (common name)<input data-k="species" value="${v("species")}"></label>
    <label class="fl1">Scientific name (shown in italics)<input data-k="scientific" value="${v("scientific")}"></label>
    <label class="fl1">Where (place)<input data-k="location" placeholder="Barangay Bignay 2" value="${v("location")}"></label>
    <h3>Who took part</h3>
    <p class="note" style="margin:0 0 8px">MENRO is always included. Add the others that joined this time.</p>
    <div id="rPartners"></div>
    <div id="rChips" class="gal" style="margin-top:8px"></div>
    <h3>After the first paragraph</h3>
    <label class="fl1">Text (blank line = new paragraph)<textarea data-k="body2" rows="4">${v("body2")}</textarea></label>
    <h3>Photo documentation</h3>
    <p class="note" style="margin:0 0 8px">4 photos per page. A new page is added after every 4 photos (up to ${MAX_PHOTOS}).</p>
    <label class="fl1">Add photos<input type="file" id="rFile" accept="image/*" multiple></label>
    <label class="fl1">Size of all photos <span id="rAllN">100%</span><input type="range" id="rAll" min="40" max="100" step="5" value="100"></label>
    <div style="margin:-6px 0 10px"><button type="button" class="btn alt" id="rCam">Take a photo with the camera</button></div>
    <div id="rThumbs" class="gal"></div>
    <h3>Signatures</h3>
    <p class="note" style="margin:0 0 8px">Tip: in the preview, drag the signatures or the footer with the mouse to move them. They stay where you put them when you print.</p>
    <div id="sigBox"></div>
    <div style="margin:6px 0 12px"><button type="button" class="btn alt" id="rReset">Reset signature and footer position</button></div>
    <div class="tp-actions" style="justify-content:flex-start;flex-wrap:wrap">
      <button type="button" class="btn" id="rSave">Save report</button><button type="button" class="btn alt" id="rPrint">Print</button>
      <button type="button" class="btn alt" id="rDone">Save and mark letter Done</button><button type="button" class="btn alt" id="rNew">New blank report</button></div>
    <p class="note" id="rMsg" role="status"></p>
  </div><div class="rpages" id="rPages"></div></div>`;

  const q = s => sec.querySelector(s), msg = q("#rMsg");
  let pg = document.getElementById("pg");
  if (!pg) { pg = document.createElement("style"); pg.id = "pg"; document.head.appendChild(pg); }
  const preview = () => {
    const p = PAPERS[d.paper] || PAPERS.short, box = q("#rPages");
    box.style.setProperty("--w", p.w); box.style.setProperty("--h", p.h);        // the preview pages
    pg.textContent = `@page{size:${p.w}mm ${p.h}mm;margin:0}`;                    // the printed paper
    box.innerHTML = pagesHtml();
  };
  const drawPartners = () => {
    q("#rPartners").innerHTML = d.partners.map((p, i) => `<div class="chk"><input data-pi="${i}" value="${esc(p)}" placeholder="Name of the office or group"><button type="button" class="tk-act" data-prm="${i}">Remove</button></div>`).join("") + '<button type="button" class="tk-act" data-padd>+ Add another</button>';
    q("#rChips").innerHTML = SUGGEST.filter(x => !d.partners.includes(x)).map(x => `<button type="button" class="tk-act" data-chip="${esc(x)}">+ ${esc(x)}</button>`).join("");
  };
  const drawThumbs = () => {
    q("#rThumbs").innerHTML = cur.photos.map((p, i) => `<figure class="gi"><img class="prev" src="${p.data}" alt=""><input data-cap="${i}" placeholder="Caption (optional)" value="${esc(p.caption || "")}" style="max-width:200px"><label style="flex-direction:row;align-items:center;gap:6px">Size <input type="range" data-size="${i}" min="40" max="100" step="5" value="${p.size || 100}" style="width:110px"><span>${p.size || 100}%</span></label><select data-fit="${i}" style="max-width:200px"><option value="cover"${p.fit === "contain" ? "" : " selected"}>Fill the box (crops edges)</option><option value="contain"${p.fit === "contain" ? " selected" : ""}>Show the whole photo</option></select><button type="button" class="tk-act" data-trm="${i}">Remove</button></figure>`).join("");
    q("#rCam").textContent = cur.photos.length ? "Take another photo" : "Take a photo with the camera";
  };
  drawPartners(); drawThumbs(); preview();
  wireDrag(q("#rPages"));
  sigEditor(q("#sigBox"), d.sigs, { onChange: preview });
  q("#rReset").onclick = () => { d.sigPos = null; d.footPos = null; preview(); };
  if (!cur.loaded) {                                           // a saved report: bring its photos back, in their saved order
    const mine = cur;
    loadPhotos(mine.id).then(list => {
      mine.photos = (mine.data.photos || []).map(m => { const f = list.find(x => x.key === m.key); return f ? { key: m.key, data: f.data, caption: m.caption || "", size: m.size || 100, fit: m.fit || "cover", saved: true } : null; }).filter(Boolean);
      mine.loaded = true;
      if (cur === mine && sec.isConnected) { drawThumbs(); preview(); }
    }).catch(err => { msg.textContent = "Could not load the photos (" + errText(err) + ")."; });
  }

  sec.oninput = e => {
    const t = e.target;
    if (t.dataset.k) d[t.dataset.k] = t.value;
    else if (t.dataset.pi !== undefined) d.partners[+t.dataset.pi] = t.value;
    else if (t.dataset.cap !== undefined) cur.photos[+t.dataset.cap].caption = t.value;
    else if (t.dataset.size !== undefined) { cur.photos[+t.dataset.size].size = +t.value; t.nextElementSibling.textContent = t.value + "%"; }
    else if (t.dataset.fit !== undefined) cur.photos[+t.dataset.fit].fit = t.value;
    else if (t.id === "rAll") { cur.photos.forEach(p => { p.size = +t.value; }); q("#rAllN").textContent = t.value + "%"; drawThumbs(); }
    else if ("link" in t.dataset) { cur.letterId = t.value; return; }
    else return;
    preview();
  };
  sec.addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.padd !== undefined) d.partners.push("");
    else if (b.dataset.prm !== undefined) d.partners.splice(+b.dataset.prm, 1);
    else if (b.dataset.chip) d.partners.push(b.dataset.chip);
    else if (b.dataset.trm !== undefined) { const [p] = cur.photos.splice(+b.dataset.trm, 1); if (p.saved) cur.removed.push(p.key); drawThumbs(); preview(); return; }
    else return;
    drawPartners(); preview();
  });
  async function addPhotos(list) {
    msg.textContent = "";
    for (const f of list) {
      if (cur.photos.length >= MAX_PHOTOS) { msg.textContent = "Up to " + MAX_PHOTOS + " photos per report."; break; }
      try { cur.photos.push({ key: Math.random().toString(36).slice(2, 8), data: await compressImage(f), caption: "", size: 100, fit: "cover", saved: false }); }
      catch (err) { msg.textContent = errText(err); }
    }
    drawThumbs(); preview();
  }
  q("#rFile").onchange = e => { const l = [...e.target.files]; e.target.value = ""; addPhotos(l); };
  q("#rCam").onclick = async () => { try { const b = await takePhoto(); if (b) addPhotos([b]); } catch (err) { msg.textContent = err.message; } };

  async function save() {
    msg.textContent = "Saving...";
    try {
      d.photos = cur.photos.map(p => ({ key: p.key, caption: p.caption || "", size: p.size || 100, fit: p.fit || "cover" }));
      const id = await saveDocument({ id: cur.id, kind: "report", letterId: cur.letterId, title: "Activity report - " + (d.location || "untitled"), data: d }, user);
      cur.id = id;
      for (const p of cur.photos) if (!p.saved) { await savePhoto(id, p, user); p.saved = true; }
      for (const k of cur.removed) await deletePhoto(id, k);
      cur.removed = []; msg.textContent = "Saved."; return true;
    } catch (err) { msg.textContent = err.code === "permission-denied" ? "Your account is not allowed to do that." : "Could not save (" + (err.code || err.message) + ")."; return false; }
  }
  q("#rSave").onclick = save;
  q("#rPrint").onclick = () => window.print();
  q("#rNew").onclick = () => { if (confirm("Start a blank report? Anything not saved will be lost.")) { cur = blank(); go("report"); } };
  q("#rDone").onclick = async () => {
    const l = letters.find(x => x.id === cur.letterId);
    if (!l) { msg.textContent = "Link this report to a letter first."; return; }
    if (!(await save())) return;
    try { if (l.status !== "Done") await setStatus(l, "Done", user); msg.textContent = "Saved, and the letter is marked Done."; }
    catch (err) { msg.textContent = "Saved, but the letter could not be marked Done (" + (err.code || err.message) + ")."; }
  };
}
export const reportPage = { id: "report", label: "Activity report", static: true, render };