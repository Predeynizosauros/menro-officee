// sides/receiving.js - Jem: register incoming letters (with up to 5 photos), and look at all letters (read-only).
import { feedbackPage } from "../extras/feedback.js";
import { page, lettersTable } from "../core/ui.js";
import { TYPES, registerLetter } from "../core/letters.js";
import { compressImage, saveLetterImageAt, errText, MAX_PHOTOS } from "../core/images.js";
import { takePhoto } from "../core/camera.js";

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
          <label>Photos of the letter (optional, up to ${MAX_PHOTOS})<input type="file" id="regFile" accept="image/*" multiple></label>
          <div style="margin:-6px 0 13px"><button type="button" class="btn alt" id="regCam">Take a photo with the camera</button></div>
          <div id="regThumbs" class="gal"></div>
          <div class="tp-actions"><button class="btn" type="submit">Save letter</button></div>
          <p class="note" id="regMsg" role="status"></p></form></div>`);
      const f = sec.querySelector("#regForm"), msg = sec.querySelector("#regMsg"), thumbs = sec.querySelector("#regThumbs"), cam = sec.querySelector("#regCam"), file = sec.querySelector("#regFile");
      let pics = [];                                              // pictures chosen or taken so far
      const draw = () => {
        thumbs.innerHTML = pics.map((p, i) => `<figure class="gi"><img class="prev" src="${URL.createObjectURL(p)}" alt=""><button type="button" class="tk-act" data-rm="${i}">Remove</button></figure>`).join("");
        cam.textContent = pics.length ? "Take another photo" : "Take a photo with the camera";
      };
      const add = list => { for (const p of list) { if (pics.length >= MAX_PHOTOS) { msg.textContent = "Up to " + MAX_PHOTOS + " photos per letter."; break; } pics.push(p); } draw(); };
      file.onchange = () => { msg.textContent = ""; add([...file.files]); file.value = ""; };
      cam.onclick = async () => { try { msg.textContent = ""; const b = await takePhoto(); if (b) add([b]); } catch (err) { msg.textContent = err.message; } };
      thumbs.onclick = e => { const b = e.target.closest("[data-rm]"); if (b) { pics.splice(+b.dataset.rm, 1); draw(); } };

      f.onsubmit = async e => {
        e.preventDefault();
        const v = Object.fromEntries(new FormData(f)); v.subject = v.subject.trim(); v.from = v.from.trim();
        if (!v.subject || !v.from) { msg.textContent = "Please fill in the subject and the sender / office."; return; }
        f.querySelector("button[type=submit]").disabled = true; msg.textContent = "Saving...";
        try {
          const urls = [];
          for (const p of pics) urls.push(await compressImage(p));   // shrink first, so a bad file stops before anything is saved
          const id = await registerLetter(v, user);
          let failed = 0, why = "";
          for (let i = 0; i < urls.length; i++) { try { await saveLetterImageAt(id, i + 1, urls[i], user); } catch (e2) { failed++; why = errText(e2); } }
          f.reset(); pics = []; draw();
          msg.textContent = "Saved. The letter is now For Review and Jean can see it." + (failed ? " " + failed + " photo(s) could not be saved (" + why + "). You can add them from the letter's page." : "");
        } catch (err) { msg.textContent = err.code === "permission-denied" ? "Your account is not allowed to do that." : "Could not save (" + (err.code || err.message) + ")."; }
        f.querySelector("button[type=submit]").disabled = false;
      };
    } },
  { id: "all", label: "All letters", render: (sec, { letters }) =>
      page(sec, "All letters", "Click a letter to see its details and history.", `<div class="card">${lettersTable(letters.filter(l => l.status !== "Archive"))}</div>`) }
];
pages.push(feedbackPage);