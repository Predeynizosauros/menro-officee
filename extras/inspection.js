// extras/inspection.js - the Inspection / Evaluation form, now saved as a record linked to a letter.
import { esc } from "../core/ui.js";
import { saveDocument, defaultSigs, legacySigs, normSigs, moveStage, canWorkOn } from "../core/documents.js";
import { newState, panelHtml, pagesHtml, metaOf, restore, persist, wire } from "./photos.js";
import { sigEditor, sigsInspectionHtml, SIG_GRID } from "./signatories.js";
import { badge, actionsHtml, wireActions } from "./stageflow.js";

const ROWS = [{ k: "ecc", t: "ECC", p: 1 }, { k: "cnc", t: "CNC", p: 1 }, { k: "isag", t: "ISAG", p: 1 }, { k: "pco", t: "PCO ACCREDITATION / PCO ID" }, { k: "brgy", t: "BRGY. PERMIT" }, { k: "biz", t: "BUSINESS PERMIT" }, { k: "prov", t: "PROVINCIAL LGU PERMIT" }, { k: "swm", t: "SOLID WASTE MANAGEMENT SYSTEM" }];
const PAGES = { a4: "210mm 297mm", short: "215.9mm 279.4mm", long: "215.9mm 355.6mm" };
let cur = null;                                            // the document being edited

// the year printed after the MIE No.: what was typed, else the year of the inspection date, else this year
const yearOf = d => String(d.year || "").trim() || (d.dinsp ? String(d.dinsp).slice(0, 4) : String(new Date().getFullYear()));

// New form: the first "PREPARED by:" name is whoever is creating it.
const startSigs = user => { const s = defaultSigs("inspection"), p = s[0] && s[0].people[0]; if (p && !String(p.name || "").trim()) p.name = user.name; return s; };
// stage / note = where the letter is in the review flow (see core/documents.js). "" = not saved yet, or saved before the flow existed.
// createdBy = who made the document ("" while it is not saved yet). Only that person (Jayson or CJ) can edit and send it.
// taskId = the task this form was made for ("" when it was not made from a task).
const blank = user => ({ id: null, letterId: "", taskId: "", stage: "", note: "", createdBy: "", ...newState(), data: { paper: "long", text: "m", sigs: startSigs(user), c: {}, p: {} } });
export const startNew = (user, letter, task) => {
  cur = blank(user);
  if (letter) { cur.letterId = letter.id; cur.data.estab = letter.from || ""; }
  if (task) cur.taskId = task.id;
};
export const openDoc = d => {
  const saved = JSON.parse(JSON.stringify(d.data || {}));
  saved.sigs = saved.sigs ? normSigs(saved.sigs) : legacySigs("inspection", saved);          // an older form keeps the signatures it always had
  cur = { id: d.id, letterId: d.letterId || "", taskId: d.taskId || "", stage: d.stage || "", note: d.stageNote || "", createdBy: d.createdBy || "", photos: [], removed: [], loaded: false, data: saved };
  cur.data.c = cur.data.c || {}; cur.data.p = cur.data.p || {};
};

function render(sec, { user, letters, go }) {
  if (!cur) cur = blank(user);
  sec.id = "letter";                                       // the print rules in style.css look for this id
  const d = cur.data, v = k => esc(d[k] || "");
  const inp = (k, label, type) => `<label class="fl1">${label}<input data-k="${k}"${type ? ` type="${type}"` : ""} value="${v(k)}"></label>`;
  const linkable = letters.filter(l => l.status === "For Inspection" || l.id === cur.letterId);
  const opt = (a, b, n) => `<option value="${a}"${d[b] === a || (!d[b] && a === n) ? " selected" : ""}>`;

  // Who may edit: Sir JC always; Jayson or CJ only on their OWN form, and only while it is drafting or after it was returned.
  // Everyone else (Jean, while checking, or the other inspector) sees the form read-only.
  const stage = cur.stage || "Drafting";
  const mayDraft = ["Drafting", "Returned"].includes(stage);
  const owns = canWorkOn(cur, user);
  const canEdit = user.role === "menro" || (user.role === "archiving" && mayDraft && owns);
  const canSend = user.role === "archiving" && mayDraft && owns;
  const lockedNote = user.role === "archiving" && !owns
    ? `This inspection letter was made by ${esc(cur.createdBy)}. You can view and print it, but only ${esc(cur.createdBy)} can change or send it.`
    : "This form is locked while it is at this stage. You can still print it.";
  const statusBox = cur.id ? `<div id="stageBox" style="margin-bottom:12px"><h3>Status</h3><p>${badge(stage)}</p>
    ${stage === "Returned" && cur.note ? `<p><b>Note from Sir JC:</b> ${esc(cur.note)}</p>` : ""}
    ${!canEdit ? `<p class="note">${lockedNote}</p>` : ""}
    ${actionsHtml({ id: cur.id, stage, createdBy: cur.createdBy }, user)}</div>` : "";

  sec.innerHTML = `<h2 class="noprint">Inspection / Evaluation form</h2>
  <div class="letter-wrap"><div class="card noprint">
    ${statusBox}
    <fieldset id="iFields" style="border:0;margin:0;padding:0;min-width:0"${canEdit ? "" : " disabled"}>
    <h3>Linked letter</h3>
    <label class="fl1">Which incoming letter is this for?<select data-link><option value="">(No letter on record)</option>${linkable.map(l => `<option value="${esc(l.id)}"${l.id === cur.letterId ? " selected" : ""}>${esc(l.subject)} - ${esc(l.from)}</option>`).join("")}</select></label>
    <p class="note">Optional. Leave it empty if there is no incoming letter on record, for example if the request came in online or by phone.</p>
    <h3>Page</h3>
    <div class="formrow"><label>Paper size<select data-k="paper">${opt("a4", "paper")}A4</option>${opt("short", "paper")}Short (8.5 x 11 in)</option>${opt("long", "paper", "long")}Long (8.5 x 14 in)</option></select></label>
      <label>Text size<select data-k="text">${opt("s", "text")}Small</option>${opt("m", "text", "m")}Normal</option>${opt("l", "text")}Large</option></select></label></div>
    <h3>Establishment</h3>
    <div class="formrow">${inp("mie", "MIE No.")}
      <label class="fl1">MIE year (leave empty for automatic)<input data-k="year" maxlength="4" inputmode="numeric" placeholder="auto" value="${v("year")}"></label>
      ${inp("dinsp", "Date inspected", "date")}</div>
    ${inp("estab", "Name of establishment")}${inp("nature", "Nature of business")}${inp("addr", "Address")}${inp("owner", "Name of owner / PCO")}
    <div class="formrow">${inp("bpno", "Business permit no.")}${inp("contact", "Contact number")}</div>
    <h3>Compliance checklist</h3>
    ${ROWS.map(r => `<div class="chk"><span>${r.t}</span><select data-c="${r.k}">${["", "YES", "NO", "PARTIAL", "N/A"].map(o => `<option value="${o}"${(d.c[r.k] || "") === o ? " selected" : ""}>${o || "-"}</option>`).join("")}</select>${r.p ? `<input data-p="${r.k}" placeholder="permit no." value="${esc(d.p[r.k] || "")}">` : ""}</div>`).join("")}
    <h3>Findings</h3><label class="fl1">One finding per line<textarea data-k="findings" rows="5">${v("findings")}</textarea></label>
    <h3>Recommended actions</h3><label class="fl1">One action per line<textarea data-k="actions" rows="3">${v("actions")}</textarea></label>
    <h3>Signatures</h3>
    <div id="sigBox"></div>
    ${panelHtml()}
    </fieldset>
    <div class="tp-actions" style="justify-content:flex-start;flex-wrap:wrap">
      ${canEdit ? `<button type="button" class="btn" id="iSave">Save document</button>` : ""}
      <button type="button" class="btn alt" id="iPrint">Print</button>
      ${canSend ? `<button type="button" class="btn alt" id="iSend">Send to MENRO for checking</button>` : ""}
      ${user.role === "archiving" || user.role === "menro" ? `<button type="button" class="btn alt" id="iNew">New blank form</button>` : ""}</div>
    <p class="note" id="iMsg" role="status"></p>
  </div>
  <div id="iRight"><div class="paper form-paper" id="paper">
    <img class="letterhead" src="assets/report-header.png" alt="Municipal Environment and Natural Resources Office">
    <div class="ftitle">INSPECTION / EVALUATION FORM</div>
    <div class="flds"><div><span>Name of Establishment:</span><b id="o_estab"></b></div><div><span>MIE No.:</span><b id="o_mie"></b><i id="o_yr"></i></div>
      <div><span>Nature of Business:</span><b id="o_nature"></b></div><div><span>Business Permit No.:</span><b id="o_bpno"></b></div>
      <div><span>Address:</span><b id="o_addr"></b></div><div><span>Date Inspected:</span><b id="o_dinsp"></b></div>
      <div><span>Name of Owner/PCO:</span><b id="o_owner"></b></div><div><span>Contact Number:</span><b id="o_contact"></b></div></div>
    <p class="cl">MENRO Compliance Checklist: Put (&#10003;) inside the box.</p>
    <table class="chk-t"><thead><tr><th>YES</th><th>NO</th><th>PARTIAL</th><th>N/A</th><th>COMPLIANCE</th></tr></thead><tbody id="o_chk"></tbody></table>
    <div class="box"><div class="rh">Environment Inspections/Findings:</div><div class="wa" id="o_find"></div><div class="rh">Recommended Actions:</div><div class="wa wa-act" id="o_act"></div></div>
    <div class="sigs" id="o_sigs"></div>
    <div class="pfoot"><img class="footer-img" src="assets/report-footer.png" alt="MENRO contact information"></div>
  </div><div id="iPhotoPages"></div></div></div>`;

  const q = s => sec.querySelector(s), msg = q("#iMsg");
  const on = (sel, fn) => { const b = q(sel); if (b) b.onclick = fn; };
  function paper() {
    const fv = k => String(d[k] || "").trim(), pp = d.paper || "a4";
    q("#paper").className = "paper form-paper " + pp + " t-" + (d.text || "m");
    let pg = document.getElementById("pg");
    if (!pg) { pg = document.createElement("style"); pg.id = "pg"; document.head.appendChild(pg); }
    pg.textContent = "@page{size:" + (PAGES[pp] || PAGES.a4) + ";margin:12mm}";
    ["mie", "estab", "nature", "bpno", "addr", "owner", "contact"].forEach(k => { q("#o_" + k).textContent = fv(k); });
    q("#o_yr").textContent = " - " + yearOf(d);
    q("#o_dinsp").textContent = d.dinsp ? new Date(d.dinsp + "T00:00").toLocaleDateString("en-PH", { year: "numeric", month: "long", day: "numeric" }) : "";
    const sg = q("#o_sigs"); sg.innerHTML = sigsInspectionHtml(d.sigs);
    sg.style.cssText = SIG_GRID;                                // two signatures per row, aligned; more than two wrap to the next row
    q("#o_chk").innerHTML = ROWS.map(r => { const c = d.c[r.k] || "", m = x => c === x ? "&#10003;" : "";
      return `<tr><td>${m("YES")}</td><td>${m("NO")}</td><td>${m("PARTIAL")}</td><td>${m("N/A")}</td><td class="lab">${r.p ? `${r.t} (If YES, specify ${r.t} permit number: <span class="ul">${esc(d.p[r.k] || "")}</span> )` : r.t}</td></tr>`; }).join("");
    const rows = k => fv(k).split("\n").map(x => x.trim()).filter(Boolean).map((x, i) => `<div class="fi"><span>${i + 1}.</span><span>${esc(x)}</span></div>`).join("");
    q("#o_find").innerHTML = rows("findings"); q("#o_act").innerHTML = rows("actions");
  }
  paper();
  sigEditor(q("#sigBox"), d.sigs, { onChange: paper });
  // photo pages: same letterhead and footer as the form, on the same paper size
  const DIM = { a4: [210, 297], short: [215.9, 279.4], long: [215.9, 355.6] };
  const ipage = inner => { const [w, h] = DIM[d.paper || "long"] || DIM.a4;
    return `<div class="ipage t-${d.text || "m"}" style="--w:${w};--h:${h}"><img class="letterhead" src="assets/report-header.png" alt="Municipal Environment and Natural Resources Office">${inner}<div class="pfoot"><img class="footer-img" src="assets/report-footer.png" alt="MENRO contact information"></div></div>`; };
  const photoPages = () => { q("#iPhotoPages").innerHTML = pagesHtml(cur.photos, ipage); };
  const ph = wire(sec, cur, { msg, onChange: photoPages });
  photoPages();
  if (!cur.loaded) { const mine = cur; restore(mine).then(() => { if (cur === mine && sec.isConnected) { ph.draw(); photoPages(); } }).catch(err => { msg.textContent = "Could not load the photos (" + (err.code || err.message) + ")."; }); }

  sec.oninput = e => {
    const t = e.target;
    if (t.dataset.k) d[t.dataset.k] = t.value; else if (t.dataset.c) d.c[t.dataset.c] = t.value; else if (t.dataset.p) d.p[t.dataset.p] = t.value; else if ("link" in t.dataset) cur.letterId = t.value; else return;
    paper(); if (t.dataset.k === "paper" || t.dataset.k === "text") photoPages();
  };
  async function save() {
    msg.textContent = "Saving...";
    try {
      if (!String(d.year || "").trim()) { d.year = yearOf(d); const yi = q('[data-k="year"]'); if (yi) yi.value = d.year; }
      d.photos = metaOf(cur);
      cur.id = await saveDocument({ id: cur.id, kind: "inspection", letterId: cur.letterId, taskId: cur.taskId, title: (d.estab || "Untitled inspection letter").trim(), data: d }, user);
      if (!cur.stage) cur.stage = "Drafting";                // a brand-new document starts in Drafting (saveDocument sets it)
      await persist(cur.id, cur, user); msg.textContent = "Saved."; return true;
    }
    catch (err) { msg.textContent = err.code === "permission-denied" ? "Your account is not allowed to do that." : "Could not save (" + (err.code || err.message) + ")."; return false; }
  }
  on("#iSave", save);
  on("#iPrint", () => window.print());
  on("#iNew", () => { if (confirm("Start a blank form? Anything not saved will be lost.")) { cur = blank(user); go("inspection"); } });
  // Jayson or CJ: save, then hand the letter to MENRO (Sir JC) for checking. The form is locked until it comes back.
  // A linked incoming letter is optional: some inspections have no letter on record (for example, they came in online).
  on("#iSend", async () => {
    const note = cur.letterId ? "" : "\n\nThis form is not linked to an incoming letter.";
    if (!confirm("Send this inspection letter to MENRO for checking? You cannot edit it until it comes back." + note)) return;
    if (!(await save())) return;
    try { await moveStage({ id: cur.id }, "For MENRO", user); cur = null; go("track"); }
    catch (err) { msg.textContent = "Saved, but it could not be sent to MENRO (" + (err.code || err.message) + ")."; }
  });
  // the review buttons (Sir JC: return / forward, Jean: send back to the preparer, the preparer: Copy to Mayor's Office)
  const box = q("#stageBox");
  if (box) wireActions(box, {
    getDoc: id => (id === cur.id ? { id: cur.id, stage, letterId: cur.letterId, createdBy: cur.createdBy } : null), user, letters,
    msg: t => { msg.textContent = t; },
    after: () => { cur = null; go("track"); }
  });
}
export const inspectionPage = { id: "inspection", label: "Inspection letter", static: true, render };