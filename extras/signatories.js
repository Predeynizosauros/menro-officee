// extras/signatories.js - the signature blocks at the bottom of every document.
//  1) sigEditor: the "Signatures" editor used inside each document form.
//     One block = one label (like "PREPARED by:") with one or more names under it.
//  2) sigs...Html: how the blocks are printed in each kind of document (label once, then each name in bold, the title right under it).
//  3) signatoriesPage: Sir JC's page for the DEFAULT signatures of new documents (MENRO's own signature is fixed and not on it).
import { esc, page } from "../core/ui.js";
import { DEFAULT_SIGS, defaultSigs, saveSigDefaults } from "../core/documents.js";

const upper = s => String(s || "").trim().toUpperCase();
const has = s => String(s || "").trim();
const shown = list => (list || []).filter(b => has(b.label) || (b.people || []).some(p => has(p.name)));
const namesOf = b => { const l = (b.people || []).filter(p => has(p.name) || has(p.title)); return l.length ? l : [{ name: "", title: "" }]; };
const row = html => `<div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-start;gap:8mm 10mm">${html}</div>`;
const MORE = ' style="display:block;margin-top:3mm"', BLOCK = ' style="display:block"';

// ---- printing ----
// Inspection form and activity report: a tidy grid, two signatures per row. In every signature the label is on top,
// then the name (bold), then the title centered right under the name. Change these three numbers to adjust the spacing.
export const SIG_GAP = "10mm";    // empty space above the first name of a signature (room to sign)
export const SIG_NEXT = "6mm";    // space above the 2nd, 3rd... name under the same label
export const SIG_GRID = "display:grid;grid-template-columns:1fr 1fr;gap:8mm 14mm;align-items:start;justify-content:stretch;";
const RESET = "all:unset;display:block;box-sizing:border-box;text-align:left;";   // ignores any old style, so the alignment is always the same
const UNIT = "all:unset;display:inline-block;box-sizing:border-box;text-align:center;max-width:100%;";   // the name and its title are ONE unit...
const LINE = "all:unset;display:block;text-align:center;";                                                 // ...so the title is centered right under the name

// One piece of HTML per signature block. extra(i, n) can add a style to block i of n blocks.
function sigBlocks(sigs, extra = () => "") {
  const list = shown(sigs), anyLabel = list.some(b => has(b.label));
  return list.map((b, i) => {
    // a signature without a label gets an empty line, so the names of both columns start on the same level
    const top = has(b.label) ? `<div style="${RESET}line-height:1.3">${esc(b.label)}</div>` : anyLabel ? `<div style="${RESET}line-height:1.3">&nbsp;</div>` : "";
    const people = namesOf(b).map((p, k) =>
      `<div style="${RESET}margin-top:${k ? SIG_NEXT : SIG_GAP}"><div style="${UNIT}"><div style="${LINE}min-height:1.3em;font-weight:700">${esc(upper(p.name))}</div>` +
      (has(p.title) ? `<div style="${LINE}">${esc(p.title)}</div>` : "") + `</div></div>`).join("");
    return `<div style="${RESET}break-inside:avoid;${extra(i, list.length)}">${top}${people}</div>`;
  });
}

// Inspection form: the grid itself is made by the form (it uses SIG_GRID on the container).
export function sigsInspectionHtml(sigs) {
  return sigBlocks(sigs).join("");
}

// Outgoing letter: one block with one name looks exactly like before; several blocks sit side by side.
export function sigsOutgoingHtml(sigs) {
  const list = shown(sigs).map(b => `<div class="osig">${has(b.label) ? `<span${BLOCK}>${esc(b.label)}</span>` : ""}` +
    namesOf(b).map((p, i) => `<b${i ? MORE : ""}>${esc(upper(p.name))}</b>${has(p.title) ? `<span${i ? BLOCK : ""}>${esc(p.title)}</span>` : ""}`).join("") + `</div>`);
  return list.length > 1 ? row(list.join("")) : list.join("");
}

// Activity report: the same grid as the inspection form, kept at the bottom of the page.
// Two or more blocks go left and right ("PREPARED by:" first, then "NOTED BY:" or MENRO's signature).
// A single block sits on the right.
export function sigsReportHtml(sigs) {
  const blocks = sigBlocks(sigs, (i, n) => n === 1 ? "grid-column:2;" : "");
  return blocks.length ? `<div style="${SIG_GRID}margin:auto 0 8mm;">${blocks.join("")}</div>` : "";
}

// ---- the editor ----
// box = an empty element, sigs = the array to edit (it is changed in place), onChange = called after every change.
// A locked block is MENRO's own signature: it is only shown as fixed text. It has no edit, move or remove buttons anywhere.
export function sigEditor(box, sigs, { onChange = () => {} } = {}) {
  const card = (inner, extra = "") => `<div style="border:1px solid #d6ddd8;border-radius:8px;padding:10px;margin:0 0 8px;${extra}">${inner}</div>`;
  const draw = () => {
    box.innerHTML = sigs.map((b, bi) => {
      if (b.locked) {
        const who = b.people.filter(p => has(p.name)).map(p => `<b>${esc(upper(p.name))}</b>${has(p.title) ? ", " + esc(p.title) : ""}`).join("; ");
        return card(`<b>Fixed signature:</b> ${has(b.label) ? esc(b.label) + " " : ""}${who}<p class="note" style="margin:4px 0 0">This signature is always printed and cannot be changed or removed.</p>`, "background:#f4f7f5");
      }
      return card(`<label class="fl1">Label, printed once above the names (optional)<input data-sg="${bi}.label" placeholder="e.g. PREPARED by:  or  NOTED BY:" value="${esc(b.label || "")}"></label>
      ${b.people.map((p, pi) => `<div class="formrow" style="align-items:flex-end">
        <label class="fl1">Name<input data-sg="${bi}.${pi}.name" placeholder="e.g. JUAN DELA CRUZ" value="${esc(p.name || "")}"></label>
        <label class="fl1">Title under the name<input data-sg="${bi}.${pi}.title" placeholder="e.g. MENRO STAFF" value="${esc(p.title || "")}"></label>
        ${b.people.length > 1 ? `<button type="button" class="tk-act" data-sgact="rmp" data-b="${bi}" data-p="${pi}">Remove name</button>` : ""}</div>`).join("")}
      <div class="tp-actions" style="justify-content:flex-start;flex-wrap:wrap">
        <button type="button" class="btn alt" data-sgact="addp" data-b="${bi}">+ Add another name</button>
        <button type="button" class="tk-act" data-sgact="up" data-b="${bi}"${bi === 0 ? " disabled" : ""}>Move up</button>
        <button type="button" class="tk-act" data-sgact="down" data-b="${bi}"${bi === sigs.length - 1 ? " disabled" : ""}>Move down</button>
        <button type="button" class="tk-act" data-sgact="rm" data-b="${bi}">Remove this signature</button></div>`);
    }).join("") +
      `<div class="tp-actions" style="justify-content:flex-start"><button type="button" class="btn alt" data-sgact="add">+ Add another signature (e.g. NOTED BY:)</button></div>`;
  };
  box.oninput = e => {
    const t = e.target, key = t.dataset.sg; if (!key) return;
    const [bi, a, c] = key.split("."), b = sigs[+bi]; if (!b || b.locked) return;
    if (a === "label") b.label = t.value; else if (b.people[+a]) b.people[+a][c] = t.value;
    onChange();
  };
  box.onclick = e => {
    const btn = e.target.closest("button[data-sgact]"); if (!btn) return;
    const bi = +btn.dataset.b, pi = +btn.dataset.p, act = btn.dataset.sgact;
    if (act !== "add" && sigs[bi] && sigs[bi].locked) return;                 // MENRO's signature can never be removed, moved or changed from here
    if (act === "addp") sigs[bi].people.push({ name: "", title: sigs[bi].people[sigs[bi].people.length - 1]?.title || "" });
    else if (act === "rmp") sigs[bi].people.splice(pi, 1);
    else if (act === "up" && bi > 0) sigs.splice(bi - 1, 0, sigs.splice(bi, 1)[0]);
    else if (act === "down" && bi < sigs.length - 1) sigs.splice(bi + 1, 0, sigs.splice(bi, 1)[0]);
    else if (act === "rm") sigs.splice(bi, 1);
    else if (act === "add") sigs.push({ label: "", locked: false, people: [{ name: "", title: "" }] });
    else return;
    draw(); onChange();
  };
  draw();
  return { draw };
}

// ---- Sir JC's page: the starting signatures for NEW documents ----
function render(sec, { user }) {
  const defs = { outgoing: defaultSigs("outgoing"), inspection: defaultSigs("inspection"), report: defaultSigs("report") };
  page(sec, "Signatories", "The signatures that appear on NEW documents (for example the default preparer title). Documents already saved keep their own signatures.",
    `<div class="card"><h3>Outgoing letter</h3><div id="sgOutgoing"></div></div>
     <div class="card"><h3>Inspection / Evaluation form</h3>
       <p class="note" style="margin:0 0 8px">Leave the name under "PREPARED by:" empty. It fills in with whoever creates the form. MENRO's own signature is fixed on every document and cannot be changed here.</p><div id="sgInspection"></div></div>
     <div class="card"><h3>Activity report</h3><div id="sgReport"></div></div>
     <div class="tp-actions" style="justify-content:flex-start;flex-wrap:wrap"><button type="button" class="btn" id="sgSave">Save signatories</button>
       <button type="button" class="btn alt" id="sgReset">Go back to the built-in names</button></div>
     <p class="note" id="sgMsg" role="status"></p>`);
  const q = s => sec.querySelector(s), msg = q("#sgMsg");
  const ed = {};
  for (const k of Object.keys(defs)) ed[k] = sigEditor(q("#sg" + k[0].toUpperCase() + k.slice(1)), defs[k]);
  q("#sgReset").onclick = () => {
    if (!confirm("Go back to the built-in signatures? Press Save afterwards to keep it.")) return;
    for (const k of Object.keys(defs)) { defs[k].splice(0, defs[k].length, ...JSON.parse(JSON.stringify(DEFAULT_SIGS[k]))); ed[k].draw(); }
  };
  q("#sgSave").onclick = async () => {
    if (Object.values(defs).some(list => !list.some(b => b.people.some(p => has(p.name) || has(p.title))))) { msg.textContent = "Each document needs at least one signature."; return; }
    msg.textContent = "Saving...";
    try { await saveSigDefaults(defs, user); msg.textContent = "Saved. New documents will use these signatures."; }
    catch (err) { msg.textContent = err.code === "permission-denied" ? "Your account is not allowed to do that." : "Could not save (" + (err.code || err.message) + ")."; }
  };
}
export const signatoriesPage = { id: "signatories", label: "Signatories", static: true, render };