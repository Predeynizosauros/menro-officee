// extras/outgoing.js - other outgoing letters (not inspection forms): saved, printable, with the MENRO header and footer.
import { esc } from "../core/ui.js";
import { saveDocument, defaultSigs, legacySigs, normSigs } from "../core/documents.js";
import { setStatus } from "../core/letters.js";
import { sigEditor, sigsOutgoingHtml } from "./signatories.js";

const DIM = { a4: [210, 297], short: [215.9, 279.4], long: [215.9, 330.2] };
const SIZE = { s: "11pt", m: "12pt", l: "13pt" };
let cur = null;
const todayISO = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });
// taskId = the task this letter was made for ("" when it was not made from a task)
const blank = () => ({ id: null, letterId: "", taskId: "", data: { paper: "a4", text: "m", date: todayISO(), dateStyle: "mdy", dateAlign: "left", salutation: "Sir/Madam:", sigs: defaultSigs("outgoing") } });
export const startOutgoing = (letter, task) => {
  cur = blank();
  if (letter) { cur.letterId = letter.id; cur.data.toOffice = letter.from || ""; cur.data.subject = "Re: " + (letter.subject || ""); }
  if (task) { cur.taskId = task.id; cur.data.subject = task.title || ""; }
};
export const openOutgoing = d => {
  const saved = JSON.parse(JSON.stringify(d.data || {}));
  cur = { id: d.id, letterId: d.letterId || "", taskId: d.taskId || "", data: Object.assign(blank().data, saved) };
  cur.data.sigs = saved.sigs ? normSigs(saved.sigs) : legacySigs("outgoing", saved);          // an older letter keeps the signature it always had
};

// The date in the style the office chooses.
function formalDate(iso, style) {
  if (!iso) return "";
  const d = new Date(iso + "T00:00:00Z"), o = { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" };
  if (style === "dmy") return d.toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" });
  const mdy = d.toLocaleDateString("en-US", o);
  return style === "caps" ? mdy.toUpperCase() : mdy;
}

function render(sec, { user, letters, go }) {
  if (!cur) cur = blank();
  sec.id = "letter";                                        // print rules in style.css look for this id
  const d = cur.data, v = k => esc(d[k] || "");
  const inp = (k, label, type) => `<label class="fl1">${label}<input data-k="${k}"${type ? ` type="${type}"` : ""} value="${v(k)}"></label>`;
  const sel = (k, list, def) => `<select data-k="${k}">` + list.map(([val, name]) => `<option value="${val}"${(d[k] || def) === val ? " selected" : ""}>${name}</option>`).join("") + "</select>";
  const linkable = letters.filter(l => l.status !== "Archive" || l.id === cur.letterId);
  sec.innerHTML = `<h2 class="noprint">Outgoing letter</h2>
  <div class="letter-wrap"><div class="card noprint">
    <h3>Linked letter</h3>
    <label class="fl1">Is this a reply to an incoming letter?<select data-link><option value="">(not linked)</option>${linkable.map(l => `<option value="${esc(l.id)}"${l.id === cur.letterId ? " selected" : ""}>${esc(l.subject)} - ${esc(l.from)}</option>`).join("")}</select></label>
    <h3>Page</h3>
    <div class="formrow"><label>Paper size${sel("paper", [["a4", "A4"], ["short", "Short (8.5 x 11 in)"], ["long", "Long (8.5 x 13 in)"]], "a4")}</label>
      <label>Text size${sel("text", [["s", "Small"], ["m", "Normal"], ["l", "Large"]], "m")}</label></div>
    <h3>Letter</h3>
    <div class="formrow">${inp("date", "Date", "date")}<label>Date style${sel("dateStyle", [["mdy", "December 6, 2026"], ["dmy", "6 December 2026"], ["caps", "DECEMBER 6, 2026"]], "mdy")}</label></div>
    <label class="fl1">Date position${sel("dateAlign", [["left", "Left"], ["right", "Right"]], "left")}</label>
    ${inp("toName", "To (name)")}${inp("toTitle", "Position")}${inp("toOffice", "Office / address")}
    ${inp("subject", "Subject")}${inp("salutation", "Salutation")}
    <label class="fl1">Body (leave a blank line between paragraphs)<textarea data-k="body" rows="10">${v("body")}</textarea></label>
    <h3>Signatures</h3>
    <div id="sigBox"></div>
    <div class="tp-actions" style="justify-content:flex-start;flex-wrap:wrap">
      <button type="button" class="btn" id="oSave">Save document</button>
      <button type="button" class="btn alt" id="oPrint">Print</button>
      <button type="button" class="btn alt" id="oDone">Save and mark letter Done</button>
      <button type="button" class="btn alt" id="oNew">New blank letter</button></div>
    <p class="note" id="oMsg" role="status"></p>
  </div>
  <div class="rpages"><div class="rpage" id="oPage"><img class="rh" src="assets/report-header.png" alt="" onerror="this.style.visibility='hidden'">
    <div class="rmain" id="oMain"><div class="od" id="p_date"></div><div class="od" id="p_to"></div><div class="od" id="p_subj"></div><div class="ob rbody" id="p_body"></div>
      <div id="p_sigs" style="display:contents"></div></div>
    <img class="rf" src="assets/report-footer.png" alt="" onerror="this.style.visibility='hidden'"></div>
    <p class="note noprint" id="oFit" style="margin:0"></p></div></div>`;

  const q = s => sec.querySelector(s), msg = q("#oMsg");
  function paper() {
    const fv = k => String(d[k] || "").trim(), pp = d.paper || "a4", [w, h] = DIM[pp] || DIM.a4;
    const pgBox = q("#oPage");
    pgBox.style.width = w + "mm"; pgBox.style.height = h + "mm"; pgBox.style.fontSize = SIZE[d.text] || SIZE.m;
    let pg = document.getElementById("pg");
    if (!pg) { pg = document.createElement("style"); pg.id = "pg"; document.head.appendChild(pg); }
    pg.textContent = "@page{size:" + w + "mm " + h + "mm;margin:0}";
    const dt = q("#p_date"); dt.textContent = formalDate(d.date, d.dateStyle); dt.className = "od" + (d.dateAlign === "right" ? " right" : "");
    q("#p_to").innerHTML = [fv("toName"), fv("toTitle"), fv("toOffice")].filter(Boolean).map((x, i) => i === 0 ? `<b>${esc(x)}</b>` : esc(x)).join("<br>") + (fv("salutation") ? `<p style="margin:4mm 0 0">${esc(fv("salutation"))}</p>` : "");
    q("#p_subj").innerHTML = fv("subject") ? `<b>SUBJECT:</b> ${esc(fv("subject"))}` : "";
    q("#p_body").innerHTML = fv("body").split(/\n\s*\n/).map(p => p.trim()).filter(Boolean).map(p => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`).join("");
    q("#p_sigs").innerHTML = sigsOutgoingHtml(d.sigs);
    const m = q("#oMain");                                   // warn when the letter no longer fits on one page
    q("#oFit").textContent = m.scrollHeight > m.clientHeight + 2 ? "This letter is longer than one page. Shorten it, or choose a smaller text size or a longer paper." : "";
  }
  paper();
  sigEditor(q("#sigBox"), d.sigs, { onChange: paper });

  sec.oninput = e => {
    const t = e.target;
    if (t.dataset.k) d[t.dataset.k] = t.value; else if ("link" in t.dataset) cur.letterId = t.value; else return;
    paper();
  };
  async function save() {
    msg.textContent = "Saving...";
    try { cur.id = await saveDocument({ id: cur.id, kind: "other", letterId: cur.letterId, taskId: cur.taskId, title: (d.subject || "Untitled letter").trim(), data: d }, user); msg.textContent = "Saved."; return true; }
    catch (err) { msg.textContent = err.code === "permission-denied" ? "Your account is not allowed to do that." : "Could not save (" + (err.code || err.message) + ")."; return false; }
  }
  q("#oSave").onclick = save;
  q("#oPrint").onclick = () => window.print();
  q("#oNew").onclick = () => { if (confirm("Start a blank letter? Anything not saved will be lost.")) { cur = blank(); go("outgoing"); } };
  q("#oDone").onclick = async () => {
    const l = letters.find(x => x.id === cur.letterId);
    if (!l) { msg.textContent = "Link this letter to an incoming letter first."; return; }
    if (!(await save())) return;
    try { if (l.status !== "Done") await setStatus(l, "Done", user); msg.textContent = "Saved, and the incoming letter is marked Done."; }
    catch (err) { msg.textContent = "Saved, but the incoming letter could not be marked Done (" + (err.code || err.message) + ")."; }
  };
}
export const outgoingPage = { id: "outgoing", label: "New document", static: true, render };