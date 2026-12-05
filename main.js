// main.js - starts the app: login, picks the side for this account, draws its pages.
import { onUser, logout } from "./core/auth.js";
import { watchLetters } from "./core/letters.js";
import { esc } from "./core/ui.js";
import { renderDetail } from "./core/detail.js";
import { watchEvents } from "./core/events.js";
import { watchDocuments } from "./core/documents.js";
import { watchPRs } from "./core/pr.js";
import { watchNests } from "./core/nests.js";
import * as pr from "./sides/pr.js";
import * as receiving from "./sides/receiving.js";
import * as approval from "./sides/approval.js";
import * as archiving from "./sides/archiving.js";
import * as menro from "./sides/menro.js";
import * as tv from "./sides/tv.js";
import { tvUpdate, closeTV } from "./extras/tv.js";

const SIDES = { receiving, approval, archiving, menro, tv, pr };
const nav = document.getElementById("nav"), main = document.getElementById("main"), who = document.getElementById("who"), box = document.getElementById("loginBox");
let me = null, letters = [], events = [], documents = [], prs = [], nests = [], stopNest = null, stopEv = null, stopDoc = null, stopPr = null, stop = null, page = null, openId = null;

const go = id => { page = SIDES[me.role].pages.find(p => p.id === id) || page; openId = null; draw(); window.scrollTo(0, 0); };

function draw(fromData) {
  if (!me || !page) return;
  if (fromData && (page.static || (page.hold && page.hold())) && openId == null) return;      // never redraw a form while someone is filling it in
  main.innerHTML = "";
  const sec = document.createElement("section");
  sec.className = "on";
  main.appendChild(sec);
  const l = openId != null ? letters.find(x => x.id === openId) : null;
  if (l) renderDetail(sec, l, me, () => { openId = null; draw(); });
  else { openId = null; page.render(sec, { user: me, letters, events, documents, prs, nests, go }); }
  nav.querySelectorAll("button").forEach(b => b.classList.toggle("on", b.dataset.id === page.id));
}

onUser(u => {
  if (stop) { stop(); stop = null; }
  if (stopEv) { stopEv(); stopEv = null; }
  if (stopDoc) { stopDoc(); stopDoc = null; }
  if (stopPr) { stopPr(); stopPr = null; }
  if (stopNest) { stopNest(); stopNest = null; }
  closeTV(); document.body.classList.toggle("tv-only", !!u && u.role === "tv");
  me = u; box.hidden = !!u;
  if (!u) { nav.innerHTML = ""; main.innerHTML = ""; who.innerHTML = ""; letters = []; return; }
  const side = SIDES[u.role];
  nav.innerHTML = side.pages.map(p => `<button type="button" data-id="${p.id}"><span class="tx">${esc(p.label)}</span></button>`).join("");
  page = side.pages[0]; openId = null;
  who.innerHTML = `<small>Logged in</small><span>${esc(u.name)} &middot; ${esc(u.label)}</span><button type="button" class="lo">Log out</button>`;
  who.querySelector(".lo").onclick = logout;
  draw();
  stopEv = watchEvents(e => { events = e; tvUpdate({ letters, events, prs }); draw(true); }, err => console.error(err));
  if (["menro", "pr", "tv"].includes(u.role)) stopPr = watchPRs(x => { prs = x; tvUpdate({ letters, events, prs }); draw(true); }, err => console.error(err));
  if (["menro", "archiving"].includes(u.role)) stopNest = watchNests(x => { nests = x; draw(true); }, err => console.error(err));
  stopDoc = watchDocuments(x => { documents = x; draw(true); }, err => console.error(err));
  stop = watchLetters(l => { letters = l; tvUpdate({ letters, events, prs }); draw(true); },
    err => { main.innerHTML = `<section class="on"><p class="empty">Could not load the letters (${esc(err.code || err.message)}).</p></section>`; });
});

nav.onclick = e => {
  const b = e.target.closest("button");
  if (!b || !me) return;
  page = SIDES[me.role].pages.find(p => p.id === b.dataset.id);
  openId = null;
  draw();
};
main.onclick = e => {
  const row = e.target.closest("[data-open]");
  if (row) { openId = row.dataset.open; draw(); window.scrollTo(0, 0); }
};