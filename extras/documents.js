// extras/documents.js - the list of saved documents, with search.
import { esc, fmtWhen, page } from "../core/ui.js";
import { canWorkOn } from "../core/documents.js";
import { openDoc } from "./inspection.js";
import { openOutgoing } from "./outgoing.js";
import { openReport } from "./report.js";

let q = "";
function render(sec, { documents, letters, go, user }) {
  const subj = id => { const l = letters.find(x => x.id === id); return l ? l.subject : ""; };
  // Jayson and CJ only see the documents they made themselves. Sir JC and Jean see everything.
  const list = documents.filter(d => canWorkOn(d, user)).filter(d => !q || [d.title, subj(d.letterId), d.createdBy].join(" ").toLowerCase().includes(q));
  page(sec, "Saved documents", "Inspection letters and other outgoing letters. Click one to open, edit or reprint it.",
    `<div class="card"><label style="max-width:340px;margin-bottom:14px">Search<input id="dq" type="search" value="${esc(q)}" placeholder="Name, letter, who made it..."></label>` +
    (list.length ? `<div class="tablewrap"><table><thead><tr><th>Document</th><th>Type</th><th>For letter</th><th>Prepared by</th><th>Last updated</th></tr></thead><tbody>` +
      list.map(d => `<tr class="click" data-doc="${esc(d.id)}"><td>${esc(d.title)}</td><td>${d.kind === "report" ? "Activity report" : d.kind === "other" ? "Letter" : "Inspection letter"}</td><td>${esc(subj(d.letterId)) || "—"}</td><td>${esc(d.createdBy)}</td><td>${fmtWhen(d.updatedAt)}</td></tr>`).join("") + `</tbody></table></div>`
      : '<p class="empty">No saved documents yet.</p>') + `</div>`);
  const box = sec.querySelector("#dq");
  box.oninput = () => { q = box.value.toLowerCase().trim(); const at = box.selectionStart; render(sec, { documents, letters, go, user }); const b = sec.querySelector("#dq"); b.focus(); b.setSelectionRange(at, at); };
  sec.onclick = e => { const r = e.target.closest("[data-doc]"); if (!r) return; const d = documents.find(x => x.id === r.dataset.doc); if (d) { if (d.kind === "report") { openReport(d); go("report"); } else if (d.kind === "other") { openOutgoing(d); go("outgoing"); } else { openDoc(d); go("inspection"); } } };
}
export const documentsPage = { id: "docs", label: "Saved documents", render };