// core/ui.js - small helpers every side uses.
export const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Date (and time, when it was saved) in Philippine style. Old letters only have a date.
export function fmtWhen(s) {
  if (!s) return "—";
  const d = new Date(s.length > 10 ? s : s + "T00:00");
  if (isNaN(d)) return esc(s);
  const date = d.toLocaleDateString("en-PH", { year: "numeric", month: "short", day: "numeric" });
  return s.length > 10 ? d.toLocaleString("en-PH", { timeZone: "Asia/Manila", year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : date;
}
export const badge = s => `<span class="sb" data-s="${esc(s)}">${esc(s)}</span>`;

export function lettersTable(list) {
  if (!list.length) return '<p class="empty">No letters here yet.</p>';
  return `<div class="tablewrap"><table><thead><tr><th>Subject</th><th>Sender / Office</th><th>Type</th><th>Status</th><th>Received</th><th>Assigned</th></tr></thead><tbody>` +
    list.map(l => `<tr class="click" data-open="${esc(l.id)}"><td>${esc(l.subject)}</td><td>${esc(l.from)}</td><td>${esc(l.type || "")}</td><td>${badge(l.status)}</td><td>${fmtWhen(l.receivedAt || l.received)}</td><td>${esc(l.holder || "Unassigned")}</td></tr>`).join("") +
    `</tbody></table></div>`;
}

// A page = a title, a short line under it, and some html.
export function page(sec, title, sub, html) {
  sec.innerHTML = `<h2>${esc(title)}</h2>${sub ? `<p class="tk-sub" style="margin:-16px 0 20px">${esc(sub)}</p>` : ""}${html}`;
}
