// extras/track.js - Inspection letter tracker: where every inspection letter is, and what is waiting for you.
// Everyone who has this page can see the stages. The buttons only show for the person whose turn it is.
import { esc } from "../core/ui.js";
import { canWorkOn } from "../core/documents.js";
import { openDoc } from "./inspection.js";
import { badge, actionsHtml, wireActions, flash } from "./stageflow.js";

// the stages that need each role to act
const MINE = { archiving: ["Returned", "For Mayor"], menro: ["For MENRO"], approval: ["For Admin"] };
// Jean follows the stages and presses her button, but does not open the full inspection letter
const canOpen = user => user.role !== "approval";
let typing = false;                                          // true while someone is writing a note, so a live update does not erase it
const when = iso => iso ? new Date(iso).toLocaleString("en-PH", { timeZone: "Asia/Manila", dateStyle: "medium", timeStyle: "short" }) : "";

const STEPS = ["Drafting", "For MENRO", "For Admin", "For Mayor", "Sent"];     // the normal road of a letter
const SHORT = ["Drafting", "MENRO check", "Admin", "Mayor's copy", "Sent"];     // what is written under each step
const owner = d => d.createdBy || "Jayson";                                      // old documents have no owner
// who has the letter right now
const holder = d => ({ Drafting: owner(d), Returned: owner(d), "For MENRO": "Sir JC", "For Admin": "Approval", "For Mayor": owner(d) })[d.stage] || "";
const days = iso => { const t = Date.parse(iso || ""); return isNaN(t) ? null : Math.max(0, Math.floor((Date.now() - t) / 864e5)); };

function steps(d) {
  const ret = d.stage === "Returned";
  const at = ret ? 0 : Math.max(0, STEPS.indexOf(d.stage));                      // a returned letter is back at the first step
  return `<ol class="ix-steps" aria-label="Progress">` + SHORT.map((t, i) =>
    `<li class="${i < at ? "done" : i === at ? "now" : ""}"${i === at ? ' aria-current="step"' : ""}>${esc(i === 0 && ret ? "Returned" : t)}</li>`).join("") + `</ol>`;
}

function render(sec, { user, documents, letters, go }) {
  typing = false;
  // documents saved before the stage flow have no stage and are not listed here
  const all = documents.filter(d => d.kind === "inspection" && d.stage);
  const hist = d => Array.isArray(d.stageHistory) ? d.stageHistory : [];
  const lastAt = d => (hist(d)[hist(d).length - 1] || {}).at || d.updatedAt || "";
  const oldest = (a, b) => String(lastAt(a)).localeCompare(String(lastAt(b)));
  const newest = (a, b) => oldest(b, a);
  // "Waiting for you": the right stage, and (for Jayson and CJ) only the letters they made themselves
  const mine = all.filter(d => (MINE[user.role] || []).includes(d.stage) && canWorkOn(d, user)).sort(oldest);
  const rest = all.filter(d => !mine.includes(d) && d.stage !== "Sent").sort(newest);
  const sentAll = all.filter(d => d.stage === "Sent" && !d.archived).sort(newest);
  const archAll = all.filter(d => d.stage === "Sent" && d.archived).sort(newest);
  const sent = sentAll.slice(0, 30), archived = archAll.slice(0, 30);

  const row = (d, isMine) => {
    const l = letters.find(x => x.id === d.letterId), last = hist(d)[hist(d).length - 1];
    const n = d.stage === "Sent" ? null : days(lastAt(d));
    const age = n === null ? "" : `<span class="ix-age${n >= 3 ? " late" : ""}">${n === 0 ? "Moved today" : n + (n === 1 ? " day" : " days") + " at this stage"}</span>`;
    const who = d.stage === "Sent" ? "" : `<span class="ix-with">Now with <b>${esc(holder(d))}</b></span>`;
    return `<div class="ix-card${isMine ? " mine" : ""}" data-s="${esc(d.stage)}">
      <div class="ix-top">
        <div class="ix-id">
          <div class="ix-title" data-flag="${esc(d.id)}">${esc(d.title || "Untitled inspection letter")}</div>
          <p class="ix-letter${l ? "" : " dim"}">${l ? "Incoming letter: <b>" + esc(l.subject) + "</b> <small>" + esc(l.from) + "</small>" : "Not linked to an incoming letter"}</p>
        </div>
        <div class="ix-right">${badge(d.stage)}${canOpen(user) ? `<button type="button" class="btn alt ix-open" data-view="${esc(d.id)}">Open</button>` : ""}</div>
      </div>
      ${steps(d)}
      <div class="ix-meta">
        ${who}${age}
        ${d.createdBy ? `<span>Prepared by <b>${esc(d.createdBy)}</b></span>` : ""}
        ${d.stage === "Sent" && last ? `<span>Copy sent to the Mayor's Office on <b>${esc(when(last.at))}</b> by ${esc(last.by)}</span>`
          : last ? `<span>Last update: ${esc(last.by)} &middot; ${esc(when(last.at))}</span>` : ""}
        ${d.archived ? `<span>Archived on <b>${esc(when(d.archivedAt))}</b> by ${esc(d.archivedBy)}</span>` : ""}
      </div>
      ${d.stage === "Returned" && d.stageNote ? `<p class="ix-note"><b>Note from Sir JC:</b> ${esc(d.stageNote)}</p>` : ""}
      ${actionsHtml(d, user)}
    </div>`;
  };
  const section = (id, title, list, total, empty, isMine) =>
    `<div class="ix-sec${isMine ? " wait" : ""}" id="${id}"><h3>${title}</h3><span class="ix-count">${list.length < total ? list.length + " of " + total : total}</span></div>` +
    (list.length ? list.map(d => row(d, isMine)).join("") : `<div class="ix-empty">${empty}</div>`);
  const tile = (id, n, label, cls) => `<button type="button" class="ix-stat ${cls}" data-jump="${id}"><b>${n}</b><span>${label}</span></button>`;
  const fresh = flash.text && Date.now() - flash.at < 8000 ? esc(flash.text) : "";
  const hasMine = !!MINE[user.role];

  sec.innerHTML = `<div class="ix-head"><h2>Inspection letter tracker</h2>
      <p class="ix-sub">Follow every inspection letter from drafting to the Mayor's Office copy.</p></div>
    <p class="ix-msg" id="tMsg" role="status">${fresh}</p>
    <div class="ix-stats">
      ${hasMine ? tile("ix-wait", mine.length, "Waiting for you", "wait") : ""}
      ${tile("ix-prog", rest.length, "In progress", "prog")}
      ${tile("ix-sent", sentAll.length, "Copy sent", "sent")}
      ${tile("ix-arch", archAll.length, "Archived", "arch")}
    </div>
    ${hasMine ? section("ix-wait", "Waiting for you", mine, mine.length, "You're all caught up. Nothing is waiting for you.", true) : ""}
    ${section("ix-prog", "In progress", rest, rest.length, "No other inspection letters are in progress.")}
    ${section("ix-sent", "Copy sent to the Mayor's Office", sent, sentAll.length, "No copies have been sent yet.")}
    ${section("ix-arch", "Archived", archived, archAll.length, "No inspection letters have been archived yet.")}`;

  sec.onclick = e => {
    const j = e.target.closest("[data-jump]");
    if (j) { const t = sec.querySelector("#" + j.dataset.jump); if (t) t.scrollIntoView({ behavior: "smooth", block: "start" }); return; }
    const v = e.target.closest("[data-view]");
    if (!v || !canOpen(user)) return;
    const d = documents.find(x => x.id === v.dataset.view);
    if (d) { openDoc(d); go("inspection"); }
  };
  sec.oninput = e => { if (e.target.matches("[data-note]")) typing = true; };
  wireActions(sec, {
    getDoc: id => documents.find(x => x.id === id), user, letters,
    msg: t => { const m = sec.querySelector("#tMsg"); if (m) m.textContent = t; },
    after: () => { typing = false; }
  });
}

export const trackPage = { id: "track", label: "Inspection tracker", render, hold: () => typing };