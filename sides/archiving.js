// sides/archiving.js - Jayson and CJ: letters ready for documents, the inspection letter, saved documents, archive.
import { page, lettersTable, esc, fmtWhen } from "../core/ui.js";
import { isMine } from "../core/letters.js";
import { inspectionPage, startNew } from "../extras/inspection.js";
import { outgoingPage } from "../extras/outgoing.js";
import { reportPage } from "../extras/report.js";
import { documentsPage } from "../extras/documents.js";
import { nestPage } from "../extras/nests.js";
import { inventoryPage } from "../extras/inventory.js";  
import { trackPage } from "../extras/track.js";
import { tasksPage } from "../extras/tasks.js";


export const pages = [
  { id: "ready", label: "Ready for documents", render: (sec, { letters, documents, user, go }) => {
      const list = letters.filter(l => l.status === "For Inspection" && isMine(l, user));
      page(sec, "Ready for documents (" + list.length + ")", "Letters set to For Inspection that are given to you. Create the inspection letter from here, or click a letter to see its details.",
        `<div class="card">` + (list.length ? `<div class="tablewrap"><table><thead><tr><th>Subject</th><th>Sender / Office</th><th>Received</th><th>Assigned</th><th>Documents</th><th></th></tr></thead><tbody>` +
          list.map(l => { const n = documents.filter(d => d.letterId === l.id).length;
            return `<tr class="click" data-open="${esc(l.id)}"><td>${esc(l.subject)}</td><td>${esc(l.from)}</td><td>${fmtWhen(l.receivedAt || l.received)}</td><td>${esc(l.holder || "Unassigned")}</td><td>${n ? n + " saved" : "none yet"}</td><td><button type="button" class="tk-act" data-make="${esc(l.id)}">Create inspection letter</button></td></tr>`; }).join("") +
          `</tbody></table></div>` : '<p class="empty">Nothing is waiting for documents right now.</p>') + `</div>`);
      sec.onclick = e => {
        const b = e.target.closest("[data-make]"); if (!b) return;
        e.stopPropagation(); startNew(user, letters.find(l => l.id === b.dataset.make)); go("inspection");
      };
    } },
  inspectionPage,
  trackPage,
  outgoingPage,
  reportPage,
  documentsPage,
  nestPage,
  { id: "archive", label: "Archive", render: (sec, { letters }) =>
      page(sec, "Archive", "Archived letters (read-only).", `<div class="card">${lettersTable(letters.filter(l => l.status === "Archive"))}</div>`) }
];
pages.push(inventoryPage);
pages.push(tasksPage);