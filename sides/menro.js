// sides/menro.js - Sir JC. Round 1: dashboard counts, all letters, archive, and the one-time import.
import { inspectionPage } from "../extras/inspection.js";
import { outgoingPage } from "../extras/outgoing.js";
import { reportPage } from "../extras/report.js";
import { tvPage } from "../extras/tv.js";
import { prPage } from "../extras/pr.js";
import { nestPage } from "../extras/nests.js";
import { documentsPage } from "../extras/documents.js";
import { schedulePage } from "../extras/schedule.js";
import { page, lettersTable } from "../core/ui.js";
import { STATUSES, importOld, isForwarded } from "../core/letters.js";

export const pages = [
  { id: "dash", label: "Dashboard", render: (sec, { letters, user }) => {
      const c = s => letters.filter(l => l.status === s).length;
      page(sec, "Dashboard", "", `<div class="stats">` +
        STATUSES.map((s, i) => `<div class="stat${i === 0 ? " wait" : ""}"><b>${c(s)}</b>${s}</div>`).join("") + `</div>
        <div class="card"><h3>Bring over the old letters</h3>
          <p class="note" style="margin:0 0 12px">Copies the letters saved in this browser by the old app into the shared database. Letters already copied are skipped, and nothing is deleted.</p>
          <button type="button" class="btn" id="imp">Upload saved letters</button> <span id="impMsg" class="note"></span></div>`);
      sec.querySelector("#imp").onclick = async e => {
        if (!confirm("Copy the old saved letters into the shared database?")) return;
        e.target.disabled = true;
        const msg = sec.querySelector("#impMsg");
        try {
          const r = await importOld(user.name);
          msg.textContent = r.none ? "No old letters were found in this browser." : "Done. Added " + r.added + ", skipped " + r.skipped + " already there.";
        } catch (err) { msg.textContent = "Could not finish (" + (err.code || err.message) + ")."; }
        e.target.disabled = false;
      };
    } },
  { id: "final", label: "Final review", render: (sec, { letters }) => {
      const list = letters.filter(l => l.status !== "Archive" && isForwarded(l));
      page(sec, "Final review (" + list.length + ")", "Letters Jean forwarded to you. Open one to change its status, return it, or authorize the Archive.", `<div class="card">${lettersTable(list)}</div>`);
    } },
  { id: "all", label: "All letters", render: (sec, { letters }) =>
      page(sec, "All letters", "", `<div class="card">${lettersTable(letters.filter(l => l.status !== "Archive"))}</div>`) },
  { id: "archive", label: "Archive", render: (sec, { letters }) =>
      page(sec, "Archive", "Letters you authorized for the archive.", `<div class="card">${lettersTable(letters.filter(l => l.status === "Archive"))}</div>`) }
];
pages.push(schedulePage);
pages.push(prPage, nestPage, documentsPage, inspectionPage, outgoingPage, reportPage, tvPage);