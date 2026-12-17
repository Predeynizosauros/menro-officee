// core/alerts.js - "something is waiting for you": a number on the sidebar, a red dot on each item that is
// waiting, a dot on closed sections, a small pop-up when something NEW arrives while the app is open,
// and the count in the browser tab title.
// Nothing is saved anywhere. Everything is worked out from the data the app already loads, so it all goes
// away by itself once the person has handled the item.
//
// To add a new kind of alert: add a rule in waitingItems() (the items waiting for each role, per sidebar page id)
// and a sentence in WORDS. The number, the dots and the pop-up all come from that.
import { esc } from "./ui.js";
import { isForwarded, isMine } from "./letters.js";
import * as docs from "./documents.js";
import { waitingOn as taskWaitingOn } from "./tasks.js";      // NEW

// Jayson and CJ each work only on their own inspection letters (the same rule as the tracker).
const mine = (d, u) => (typeof docs.canWorkOn === "function" ? docs.canWorkOn(d, u) : (!d.createdBy || d.createdBy === u.name));

// The ITEMS waiting for this person, per sidebar page id.
// `more` holds extra lists that load separately (for example { prs, tasks }). It is undefined until they have loaded.
export function waitingItems(u, letters, documents, more = {}) {
  const live = letters.filter(l => l.status !== "Archive");
  const insp = documents.filter(d => d.kind === "inspection" && d.stage);
  // NEW: tasks waiting for this person. Left out completely until the tasks have loaded.
  const tk = more.tasks ? { tasks: more.tasks.filter(t => taskWaitingOn(t, u)) } : {};
  if (u.role === "menro") return {
    final: live.filter(isForwarded),                                                         // forwarded to Sir JC for final review
    track: insp.filter(d => d.stage === "For MENRO"),                                        // inspection letters to check
    ...tk                                                                                    // tasks to check
    // PR rules for Sir JC go here
  };
  if (u.role === "approval") return {
    new: live.filter(l => !isForwarded(l) && l.status === "For Review"),                     // new letters to forward
    all: live.filter(l => l.status === "Done"),                                              // Done, ready to archive
    track: insp.filter(d => d.stage === "For Admin" || (d.stage === "Sent" && !d.archived)), // to pass on, and sent ones to archive
    ...tk                                                                                    // tasks to follow up, send on, or archive
  };
  if (u.role === "archiving") return {
    ready: letters.filter(l => l.status === "For Inspection" && isMine(l, u)),               // letters ready for documents (only mine)
    track: insp.filter(d => (d.stage === "Returned" || d.stage === "For Mayor") && mine(d, u)),
    ...tk                                                                                    // tasks given to me
  };
  // if (u.role === "pr") return { pr: ... }   <- PR rules for Zeus go here
  if (u.role === "pr" || u.role === "payroll") return { ...tk };                             // NEW: Zeus and Alan only have tasks to wait for (so far)
  if (u.role === "tv") return {};
  return {};
}

// Just the counts.
export function waiting(u, letters, documents, more) {
  const w = waitingItems(u, letters, documents, more), o = {};
  for (const id of Object.keys(w)) o[id] = w[id].length;
  return o;
}

// the words used in the pop-up and when you hover a number: [one, many]
const WORDS = {
  final: ["letter forwarded to you for final review", "letters forwarded to you for final review"],
  new: ["new letter to forward", "new letters to forward"],
  all: ["letter is Done and ready to archive", "letters are Done and ready to archive"],
  ready: ["letter ready for documents", "letters ready for documents"],
  track: {
    menro: ["inspection letter to check", "inspection letters to check"],
    approval: ["inspection letter for you", "inspection letters for you"],
    archiving: ["inspection letter is with you", "inspection letters are with you"]
  },
  // NEW: tasks. Sir JC checks them, Jean follows them up, everyone else has them assigned.
  tasks: {
    menro: ["task to check", "tasks to check"],
    approval: ["task for you to follow up", "tasks for you to follow up"],
    other: ["task is with you", "tasks are with you"]
  },
  messages: ["unread message", "unread messages"]
};
export const alertNote = (role, id, n) => {
  const w = id === "track" ? WORDS.track[role] : id === "tasks" ? (WORDS.tasks[role] || WORDS.tasks.other) : WORDS[id];
  return w ? n + " " + w[n === 1 ? 0 : 1] : String(n);
};

const CSS = `
#nav button[data-id], #nav .nav-toggle{display:flex;align-items:center}
#nav button[data-id] .tx{flex:1;min-width:0}
.nbadge{flex:none;margin-left:auto;min-width:20px;padding:1px 6px;border-radius:999px;background:#c0392b;color:#fff;font-size:12px;font-weight:700;line-height:1.5;text-align:center}
.ndot{flex:none;margin-left:auto;width:9px;height:9px;border-radius:50%;background:#c0392b}
.idot{display:inline-block;flex:none;width:10px;height:10px;margin-right:8px;border-radius:50%;background:#c0392b;vertical-align:middle}
.ntoasts{position:fixed;right:16px;bottom:16px;z-index:9999;display:flex;flex-direction:column;gap:10px;max-width:340px}
.ntoast{display:block;width:100%;text-align:left;border:0;border-left:5px solid #2f7d57;border-radius:10px;padding:12px 14px;background:#fff;color:#1d2b24;box-shadow:0 6px 24px rgba(0,0,0,.22);font:inherit;cursor:pointer;animation:ntin .25s ease-out}
.ntoast b{display:block;font-size:12px;letter-spacing:.04em;text-transform:uppercase;color:#2f7d57;margin-bottom:2px}
.ntoast span{display:block;font-size:15px;line-height:1.35}.ntoast small{display:block;margin-top:4px;color:#6a7a71;font-size:12px}
@keyframes ntin{from{transform:translateY(12px);opacity:0}to{transform:none;opacity:1}}
@media print{.ntoasts,.nbadge,.ndot,.idot{display:none!important}}`;

// nav = the sidebar element, go = opens a page by its id
export function createAlerts({ nav, go }) {
  if (!document.getElementById("alertcss")) { const s = document.createElement("style"); s.id = "alertcss"; s.textContent = CSS; document.head.appendChild(s); }
  let box = document.getElementById("ntoasts");
  if (!box) { box = document.createElement("div"); box.id = "ntoasts"; box.className = "ntoasts"; box.setAttribute("role", "status"); box.setAttribute("aria-live", "polite"); document.body.appendChild(box); }
  const baseTitle = document.title;
  const mainEl = document.getElementById("main");
  let prev = null, last = {}, role = "", flagged = new Set(), unreadMessages = [], previousMessageCount = null;

  function toast(text, id) {
    const t = document.createElement("button"); t.type = "button"; t.className = "ntoast";
    t.innerHTML = `<b>New</b><span>${esc(text)}</span><small>Click to open</small>`;
    t.onclick = () => { go(id); t.remove(); };
    box.appendChild(t);
    while (box.children.length > 3) box.firstChild.remove();
    setTimeout(() => t.remove(), 9000);
  }

  function paint() {
    nav.querySelectorAll(".nbadge").forEach(x => x.remove());
    nav.querySelectorAll(".message-dot").forEach(x => x.remove());
    const messageButton = nav.querySelector('button[data-id="messages"]');
    if (messageButton) {
      messageButton.removeAttribute("title");
      messageButton.removeAttribute("aria-label");
    }
    let total = 0;
    const counts = { ...last };
    if (nav.querySelector('button[data-id="messages"]')) counts.messages = unreadMessages.length;
    for (const [id, n] of Object.entries(counts)) {
      const b = n ? nav.querySelector(`button[data-id="${id}"]`) : null;
      if (!b) continue;
      total += n;
      if (id === "messages") {
        const note = alertNote(role, id, n);
        const dot = document.createElement("i");
        dot.className = "ndot message-dot";
        dot.title = note;
        b.title = note;
        b.setAttribute("aria-label", "Messages, " + note);
        b.appendChild(dot);
        continue;
      }
      const s = document.createElement("span"); s.className = "nbadge"; s.textContent = n > 99 ? "99+" : String(n); s.title = alertNote(role, id, n);
      b.appendChild(s);
    }
    nav.querySelectorAll(".nav-group").forEach(g => {                // a closed section shows a dot when something inside is waiting
      const t = g.querySelector(".nav-toggle"); if (!t) return;
      const need = g.classList.contains("shut") && !!g.querySelector(".nbadge, .message-dot"), dot = t.querySelector(".ndot");
      if (need && !dot) { const i = document.createElement("i"); i.className = "ndot"; t.appendChild(i); } else if (!need && dot) dot.remove();
    });
    document.title = total ? "(" + total + ") " + baseTitle : baseTitle;
  }

  // ---- the red dot on each waiting item in whatever page is showing ----
  // An element gets a dot when its id is in the waiting list:
  //   data-open="<id>"  letter rows (already there, it is how a row opens the letter)
  //   data-flag="<id>"  anything else (inspection cards, tasks, PRs...). The dot goes inside that element, at the start.
  // A watcher repeats this whenever the page content changes, so no page needs to call it.
  let queued = false;
  const obs = new MutationObserver(() => {
    if (queued) return; queued = true;
    requestAnimationFrame(() => { queued = false; mark(); });
  });
  function mark() {
    if (!mainEl) return;
    obs.disconnect();                                              // our own changes must not trigger the watcher
    mainEl.querySelectorAll(".idot").forEach(x => x.remove());
    if (flagged.size) mainEl.querySelectorAll("[data-open],[data-flag]").forEach(el => {
      const id = el.dataset.flag || el.dataset.open;
      if (!flagged.has(id)) return;
      const host = el.dataset.flag ? el : el.tagName === "TR" ? (el.querySelector("td") || el) : (el.firstElementChild || el);
      const d = document.createElement("i"); d.className = "idot"; d.title = "Waiting for you";
      host.insertBefore(d, host.firstChild);
    });
    obs.observe(mainEl, { childList: true, subtree: true });
  }
  if (mainEl) obs.observe(mainEl, { childList: true, subtree: true });

  return {
    // call after the letters and documents have loaded, and again after every change.
    // `more` = extra lists that load separately, e.g. { prs, tasks }  (leave a list out until it has loaded)
    update(user, letters, documents, more) {
      if (!user || user.role === "tv") return;
      role = user.role;
      const raw = waitingItems(user, letters, documents, more), counts = {};
      flagged = new Set();
      for (const id of Object.keys(raw)) if (nav.querySelector(`button[data-id="${id}"]`)) {   // only pages this person can see
        counts[id] = raw[id].length;
        raw[id].forEach(x => flagged.add(x.id));
      }
      // pop-up only when a number we already knew about goes up. A source that shows up later (still loading) is just remembered.
      if (prev) for (const [id, n] of Object.entries(counts)) if (id in prev && n > prev[id]) toast(alertNote(role, id, n - prev[id]), id);
      prev = counts; last = counts; paint(); mark();               // the first call only remembers the numbers: no pop-up for what was already there
    },
    updateMessages(messages) {
      const count = messages.length;
      if (previousMessageCount !== null && count > previousMessageCount) {
        toast(alertNote(role, "messages", count - previousMessageCount), "messages");
      }
      unreadMessages = messages;
      previousMessageCount = count;
      paint();
    },
    repaint: paint,
    mark,
    reset() { prev = null; last = {}; role = ""; flagged = new Set(); unreadMessages = []; previousMessageCount = null; document.title = baseTitle; box.innerHTML = ""; nav.querySelectorAll(".nbadge, .ndot").forEach(x => x.remove()); mark(); }
  };
}