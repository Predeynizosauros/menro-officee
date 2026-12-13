// extras/stageflow.js - the stage badge and the buttons that move an inspection letter to its next stage.
// Used by the inspection form (extras/inspection.js) and the tracker page (extras/track.js).
import { esc } from "../core/ui.js";
import { STAGE_LABEL, moveStage, archiveDocument, canWorkOn } from "../core/documents.js";
import { setStatus } from "../core/letters.js";

// the last message, so the page we jump to afterwards can still show it
export const flash = { text: "", at: 0 };

// whose letter this is, for the button texts (documents saved long ago have no owner, so they say Jayson)
const owner = d => d.createdBy || "Jayson";

export const badge = s => {
  const stage = s || "Drafting";
  return `<span class="stg" data-s="${esc(stage)}">${esc(STAGE_LABEL[stage] || stage)}</span>`;
};

// The buttons this person may press on this document right now ("" when there is nothing for them to do).
export function actionsHtml(d, user) {
  const s = d.stage || "Drafting", r = user.role, wrap = inner => `<div class="stage-actions" data-doc="${esc(d.id)}">${inner}</div>`;
  if (s === "For MENRO" && r === "menro") return wrap(
    `<label class="fl1">Note for ${esc(owner(d))} (required if you send it back)<textarea data-note rows="2" maxlength="500"></textarea></label>
     <div class="tp-actions" style="justify-content:flex-start;flex-wrap:wrap">
       <button type="button" class="btn alt" data-act="return">Not okay: return to ${esc(owner(d))}</button>
       <button type="button" class="btn" data-act="forward">Okay: forward to admin</button></div>`);
  if (s === "For Admin" && r === "approval") return wrap(
    `<div class="tp-actions" style="justify-content:flex-start"><button type="button" class="btn" data-act="toMayor">Send to ${esc(owner(d))}</button></div>`);
  if (s === "For Mayor" && r === "archiving" && canWorkOn(d, user)) return wrap(
    `<div class="tp-actions" style="justify-content:flex-start"><button type="button" class="btn" data-act="sent">Copy to Mayor's Office</button></div>`);
  // Jean archives an inspection letter after its copy was sent
  if (s === "Sent" && r === "approval" && !d.archived) return wrap(
    `<div class="tp-actions" style="justify-content:flex-start"><button type="button" class="btn" data-act="archive">Archive</button></div>`);
  return "";
}

const TO = { return: "Returned", forward: "For Admin", toMayor: "For Mayor", sent: "Sent" };
const DONE = {
  return: n => `Sent back to ${n} with your note.`,
  forward: () => "Forwarded to admin.",
  toMayor: n => `Sent to ${n} for the Mayor's Office copy.`
};

// Makes the buttons made by actionsHtml() work inside `root`.
//   getDoc(id) -> the document     msg(text) -> shows a message     after() -> called after a successful move
export function wireActions(root, { getDoc, user, letters, msg, after }) {
  root.addEventListener("click", async e => {
    const b = e.target.closest("[data-act]");
    if (!b || !root.contains(b)) return;
    const box = b.closest("[data-doc]"), d = box && getDoc(box.dataset.doc), act = b.dataset.act;
    if (!d || !(TO[act] || act === "archive")) return;
    const buttons = box.querySelectorAll("button");

    // Jean: archive an inspection letter whose copy was already sent
    if (act === "archive") {
      if (!confirm("Archive this inspection letter? It moves to the Archived list in the tracker.")) return;
      buttons.forEach(x => { x.disabled = true; });
      try { await archiveDocument(d, user); }
      catch (err) {
        buttons.forEach(x => { x.disabled = false; });
        msg(err.message === "not-allowed-now" ? "That step is no longer available. Someone may have archived it already." : err.code === "permission-denied" ? "Your account is not allowed to do that." : "Could not archive it (" + (err.code || err.message) + ").");
        return;
      }
      flash.text = "Inspection letter archived."; flash.at = Date.now();
      msg(flash.text);
      if (after) after();
      return;
    }

    const note = (box.querySelector("[data-note]") || {}).value || "";
    if (act === "return" && !note.trim()) { msg("Please write a note for " + owner(d) + " first, so they know what to fix."); return; }
    if (act === "sent" && !confirm("Mark the copy as sent to the Mayor's Office?")) return;
    buttons.forEach(x => { x.disabled = true; });
    try { await moveStage(d, TO[act], user, note); }
    catch (err) {
      buttons.forEach(x => { x.disabled = false; });
      msg(err.message === "not-yours" ? "This letter was made by " + owner(d) + ", so only " + owner(d) + " can do that."
        : err.message === "not-allowed-now" ? "That step is no longer available. Someone may have moved it already."
        : err.code === "permission-denied" ? "Your account is not allowed to do that."
        : "Could not do that (" + (err.code || err.message) + ").");
      return;
    }
    let text = DONE[act] ? DONE[act](owner(d)) : "";
    if (act === "sent") {
      // the copy is the last step: only now is the incoming letter marked Done (so Jean can archive it)
      const l = letters.find(x => x.id === d.letterId);
      if (!l) text = "Copy recorded as sent. This letter was not linked to an incoming letter, so no letter status changed.";
      else if (l.status === "Done" || l.status === "Archive") text = "Copy recorded as sent.";
      else {
        try { await setStatus(l, "Done", user); text = "Copy recorded as sent, and the incoming letter is marked Done."; }
        catch (err) { text = "Copy recorded as sent, but the incoming letter could not be marked Done (" + (err.code || err.message) + ")."; }
      }
    }
    flash.text = text; flash.at = Date.now();
    msg(text);
    if (after) after();
  });
}