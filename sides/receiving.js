// sides/receiving.js - Jem: register incoming letters, and look at all letters (read-only).
import { page, lettersTable } from "../core/ui.js";
import { TYPES, registerLetter } from "../core/letters.js";

export const pages = [
  { id: "new", label: "Register letter", static: true, render: (sec, { user }) => {
      page(sec, "Register a letter", "The date and time are recorded automatically when you save, and cannot be changed later.",
        `<div class="card"><form id="regForm" autocomplete="off">
          <label>Subject<textarea name="subject" rows="2" required></textarea></label>
          <div class="formrow"><label>Sender / Office<input name="from" maxlength="200" required></label>
            <label>Assignatory / Signatory<input name="signatory" maxlength="200"></label></div>
          <div class="formrow"><label>Letter type<select name="type">${TYPES.map(t => `<option>${t}</option>`).join("")}</select></label>
            <label>Reference number (optional)<input name="ref" maxlength="80"></label></div>
          <label>Remarks (optional)<textarea name="remarks" rows="2"></textarea></label>
          <div class="tp-actions"><button class="btn" type="submit">Save letter</button></div>
          <p class="note" id="regMsg" role="status"></p></form></div>`);
      const f = sec.querySelector("#regForm"), msg = sec.querySelector("#regMsg");
      f.onsubmit = async e => {
        e.preventDefault();
        const v = Object.fromEntries(new FormData(f)); v.subject = v.subject.trim(); v.from = v.from.trim();
        if (!v.subject || !v.from) { msg.textContent = "Please fill in the subject and the sender / office."; return; }
        f.querySelector("button").disabled = true; msg.textContent = "Saving...";
        try { await registerLetter(v, user); f.reset(); msg.textContent = "Saved. The letter is now For Review and Jean can see it."; }
        catch (err) { msg.textContent = err.code === "permission-denied" ? "Your account is not allowed to do that." : "Could not save (" + (err.code || err.message) + ")."; }
        f.querySelector("button").disabled = false;
      };
    } },
  { id: "all", label: "All letters", render: (sec, { letters }) =>
      page(sec, "All letters", "Click a letter to see its details and history.", `<div class="card">${lettersTable(letters.filter(l => l.status !== "Archive"))}</div>`) }
];