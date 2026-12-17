// extras/trash.js - restore a deleted item, or erase it for good.
import { esc, fmtWhen, page } from "../core/ui.js";
import { errText } from "../core/images.js";
import { TRASH_DAYS, listTrash, restoreItem, eraseItem } from "../core/trash.js";

function render(sec, ctx) {
  const { user } = ctx;
  if (user.role !== "menro" && user.role !== "payroll") { sec.innerHTML = '<p class="empty">Not allowed.</p>'; return; }
  page(sec, "Trash", "Deleted items stay here for " + TRASH_DAYS + " days. Press Restore to bring one back. After " + TRASH_DAYS + " days it is erased automatically.",
    `<div class="card" id="trBox"><p class="empty">Loading...</p></div><p class="note" id="trMsg" role="status"></p>`);
  const box = sec.querySelector("#trBox"), msg = sec.querySelector("#trMsg");
  let items = [];

  const draw = () => {
    box.innerHTML = items.length
      ? `<div class="tablewrap"><table><thead><tr><th>Item</th><th>Type</th><th>Deleted by</th><th>Deleted on</th><th>Days left</th><th></th></tr></thead><tbody>` +
        items.map(i => `<tr><td>${esc(i.name)}</td><td>${esc(i.label)}</td><td>${esc(i.by)}</td><td>${fmtWhen(i.at)}</td><td>${i.left <= 7 ? `<span class="tag late">${i.left}</span>` : i.left}</td>
          <td><button type="button" class="btn alt" data-rs="${esc(i.kind)}|${esc(i.id)}">Restore</button> <button type="button" class="btn alt lw-danger" data-er="${esc(i.kind)}|${esc(i.id)}">Delete forever</button></td></tr>`).join("") +
        `</tbody></table></div><div style="margin-top:12px"><button type="button" class="btn alt lw-danger" id="trEmpty">Empty trash</button></div>`
      : '<p class="empty">The trash is empty.</p>';
  };

  const load = async () => {
    try {
      items = await listTrash(user);
      const old = items.filter(i => i.left <= 0);                       // past 30 days: erase now (backup for the automatic erase)
      for (const i of old) await eraseItem(i.kind, i.id, user);
      if (old.length) { items = items.filter(i => i.left > 0); msg.textContent = old.length + (old.length === 1 ? " old item was" : " old items were") + " erased."; }
      draw();
    } catch (err) { box.innerHTML = `<p class="empty">Could not load the trash (${esc(err.code || err.message)}).</p>`; }
  };

  sec.onclick = async e => {
    const b = e.target.closest("button"); if (!b) return;
    msg.textContent = "";
    try {
      if (b.dataset.rs) {
        const [kind, id] = b.dataset.rs.split("|"); b.disabled = true;
        await restoreItem(kind, id, user);
        items = items.filter(i => !(i.kind === kind && i.id === id)); draw(); msg.textContent = "Restored.";
      } else if (b.dataset.er) {
        const [kind, id] = b.dataset.er.split("|");
        if (!confirm("Erase this item for good? This cannot be undone.")) return;
        b.disabled = true;
        await eraseItem(kind, id, user);
        items = items.filter(i => !(i.kind === kind && i.id === id)); draw(); msg.textContent = "Erased.";
      } else if (b.id === "trEmpty") {
        if (prompt("This erases everything shown in Trash for good.\nType DELETE to continue.") !== "DELETE") return;
        b.disabled = true;
        for (const i of items) await eraseItem(i.kind, i.id, user);
        items = []; draw(); msg.textContent = "The trash is empty.";
      }
    } catch (err) { msg.textContent = errText(err); b.disabled = false; }
  };
  load();
}
export const trashPage = { id: "trash", label: "Trash", static: true, render };