// main.js - starts the app: login, picks the side for this account, draws its pages.
import { onUser, logout } from "./core/auth.js";
import { watchLetters } from "./core/letters.js";
import { esc } from "./core/ui.js";
import { renderDetail } from "./core/detail.js";
import { watchEvents } from "./core/events.js";
import { watchDocuments, loadSigDefaults } from "./core/documents.js";
import { watchPRs } from "./core/pr.js";
import { watchNests } from "./core/nests.js";
import { watchWorkers } from "./core/attendance.js";
import { watchPayrolls, watchBudgets, watchAmounts } from "./core/payroll.js";
import { watchBudgetLines, watchBudgetExpenses } from "./core/budget.js";
import { watchFeedbackFrom } from "./core/feedback.js";
import { watchInventory, watchTrucks } from "./core/inventory.js";
import { createAlerts } from "./core/alerts.js";
import * as attendance from "./sides/attendance.js";
import * as payroll from "./sides/payroll.js";
import * as pr from "./sides/pr.js";
import * as receiving from "./sides/receiving.js";
import * as approval from "./sides/approval.js";
import * as archiving from "./sides/archiving.js";
import * as menro from "./sides/menro.js";
import * as tv from "./sides/tv.js";
import { tvUpdate, closeTV } from "./extras/tv.js";

const SIDES = { receiving, approval, archiving, menro, tv, pr, attendance, payroll };
const NAV_GROUPS = {
  receiving: [["Letters", ["new", "all"]], ["Client services", ["fb"]]],
  approval: [["Letter review", ["new", "fwd", "all", "archive", "track"]], ["Office", ["sched"]]],
  archiving: [["Document workflow", ["ready", "inspection", "track", "outgoing", "report"]], ["Records", ["docs", "archive"]], ["Monitoring", ["nests", "inventory"]]],
  menro: [["Letters", ["dash", "final", "all", "archive", "track"]], ["Office", ["sched", "pr", "nests", "inventory", "sat", "payroll", "budget", "tv", "wipe"]], ["Documents", ["docs", "inspection", "outgoing", "report", "signatories"]], ["Staff", ["att", "workers", "summary"]]],
  tv: [["Display", ["tv"]]],
  pr: [["Purchasing", ["pr"]], ["Budget", ["budget"]]],
  attendance: [["Staff", ["att", "workers", "summary"]], ["Payroll", ["payroll"]]],
  payroll: [["Payroll", ["payroll"]]]
};
// sections that start closed (by title). Roles not listed here start with everything open.
const START_SHUT = { menro: ["Documents", "Staff"] };
// CJ has the same side as Jayson, but no nest monitoring and no inventory. The Firestore rules block it too.
const HIDE_FOR = { "cj@menro.test": ["nests", "inventory", "archive"] };
const hiddenFor = u => HIDE_FOR[(u.email || "").toLowerCase()] || [];
// When a live listener fails, this prints WHICH one it was (for example "BLOCKED: nests permission-denied").
const bad = name => err => console.error("BLOCKED:", name, err && (err.code || err.message));
const nav = document.getElementById("nav"), main = document.getElementById("main"), who = document.getElementById("who"), box = document.getElementById("loginBox");
let me = null, letters = [], events = [], documents = [], prs = [], nests = [], workers = [], payrolls = [], budgets = [], amounts = [], payrollError = "", budgetLines = [], budgetExpenses = [], feedback = [], stopFb = null, stopWork = null, stopPayroll = null, stopBudget = null, stopAmount = null, stopBLines = null, stopBExp = null, stopNest = null, stopEv = null, stopDoc = null, stopPr = null, stop = null, page = null, openId = null, lastId = null, lettersReady = false, docsReady = false;
let inventory = [], trucks = [], stopInv = null, stopTruck = null;

const pushTv = () => tvUpdate({ letters, events, prs, nests, feedback, payrolls });
const go = id => { page = SIDES[me.role].pages.find(p => p.id === id) || page; openId = null; draw(); window.scrollTo(0, 0); };
// "something is waiting for you": numbers in the sidebar, a pop-up for new things (see core/alerts.js)
const alerts = createAlerts({ nav, go: id => go(id) });
const refreshAlerts = () => { if (me && lettersReady && docsReady) alerts.update(me, letters, documents); };
const navMarkup = (role, pages, hide = []) => NAV_GROUPS[role].map(([title, ids]) => {
  const items = ids.filter(id => !hide.includes(id)).map(id => pages.find(p => p.id === id)).filter(Boolean);
  if (!items.length) return "";
  const shut = (START_SHUT[role] || []).includes(title);
  return `<div class="nav-group${shut ? " shut" : ""}"><button type="button" class="nav-label nav-toggle" aria-expanded="${!shut}">${esc(title)}</button>${items.map(p => `<button type="button" data-id="${esc(p.id)}"><span class="tx">${esc(p.label)}</span></button>`).join("")}</div>`;
}).join("");

function draw(fromData) {
  if (!me || !page) return;
  if (fromData && (page.static || (page.hold && page.hold())) && openId == null) return;      // never redraw a form while someone is filling it in
  main.innerHTML = "";
  const sec = document.createElement("section");
  sec.className = "on";
  main.appendChild(sec);
  const l = openId != null ? letters.find(x => x.id === openId) : null;
  if (l) renderDetail(sec, l, me, () => { openId = null; draw(); });
  else {
    openId = null;
    const context = { user: me, letters, events, documents, prs, nests, workers, payrolls, budgets, amounts, payrollError, budgetLines, budgetExpenses, feedback, inventory, trucks, go };
    context.onPayrollCreated = batch => { payrolls = [batch, ...payrolls.filter(item => item.id !== batch.id)]; context.payrolls = payrolls; };
    context.redraw = () => draw();      // lets a page redraw itself with the newest data (used by Budget monitoring)
    page.render(sec, context);
  }
  nav.querySelectorAll("button").forEach(b => b.classList.toggle("on", b.dataset.id === page.id));
  // when we land on a different page, open the sidebar section it lives in
  if (page.id !== lastId) {
    lastId = page.id;
    const g = nav.querySelector(`button[data-id="${page.id}"]`)?.closest(".nav-group");
    if (g && g.classList.contains("shut")) {
      g.classList.remove("shut");
      g.querySelector(".nav-toggle")?.setAttribute("aria-expanded", "true");
      alerts.repaint();
    }
  }
}

onUser(u => {
  if (stop) { stop(); stop = null; }
  if (stopEv) { stopEv(); stopEv = null; }
  if (stopDoc) { stopDoc(); stopDoc = null; }
  if (stopPr) { stopPr(); stopPr = null; }
  if (stopNest) { stopNest(); stopNest = null; }
  if (stopInv) { stopInv(); stopInv = null; }
  if (stopTruck) { stopTruck(); stopTruck = null; }
  if (stopWork) { stopWork(); stopWork = null; }
  if (stopPayroll) { stopPayroll(); stopPayroll = null; }
  if (stopBudget) { stopBudget(); stopBudget = null; }
  if (stopAmount) { stopAmount(); stopAmount = null; }
  if (stopBLines) { stopBLines(); stopBLines = null; }
  if (stopBExp) { stopBExp(); stopBExp = null; }
  if (stopFb) { stopFb(); stopFb = null; }
  alerts.reset(); lettersReady = false; docsReady = false;
  closeTV(); document.body.classList.toggle("tv-only", !!u && u.role === "tv");
  me = u; box.hidden = !!u;
  if (!u) { nav.innerHTML = ""; main.innerHTML = ""; who.innerHTML = ""; letters = []; documents = []; payrolls = []; budgets = []; amounts = []; payrollError = ""; budgetLines = []; budgetExpenses = []; inventory = []; trucks = []; return; }
  console.log("Logged in as:", u.email, "| role:", u.role);      // helps to check that the TV account really has the tv role
  const side = SIDES[u.role];
  nav.innerHTML = navMarkup(u.role, side.pages, hiddenFor(u));
  page = side.pages[0]; openId = null; lastId = null;
  who.innerHTML = `<small>Logged in</small><span>${esc(u.name)} &middot; ${esc(u.label)}</span><button type="button" class="lo">Log out</button>`;
  who.querySelector(".lo").onclick = logout;
  draw();
  if (["menro", "archiving"].includes(u.role)) loadSigDefaults();      // the default signatures for new documents
  stopEv = watchEvents(e => { events = e; pushTv(); draw(true); }, bad("events"));
  if (["menro", "pr", "tv"].includes(u.role)) stopPr = watchPRs(x => { prs = x; pushTv(); draw(true); }, bad("purchaseRequests"));
  if (["menro", "archiving", "tv"].includes(u.role) && !hiddenFor(u).includes("nests")) stopNest = watchNests(x => { nests = x; pushTv(); draw(true); }, bad("nests"));
  // inventory and trucks (Jayson and Sir JC only, CJ is blocked)
  if (["menro", "archiving"].includes(u.role) && !hiddenFor(u).includes("inventory")) {
    stopInv = watchInventory(x => { inventory = x; draw(true); }, bad("inventoryItems"));
    stopTruck = watchTrucks(x => { trucks = x; draw(true); }, bad("trucks"));
  }
  if (["menro", "attendance"].includes(u.role)) stopWork = watchWorkers(x => { workers = x; draw(true); }, bad("workers"));
  // payroll batches (the TV can see where each one is, never the amounts)
  if (["menro", "payroll", "attendance", "tv"].includes(u.role)) {
    payrolls = []; payrollError = "";
    stopPayroll = watchPayrolls(x => { payrolls = x; payrollError = ""; pushTv(); draw(true); }, err => { payrollError = err.code || err.message; bad("payrollTracking")(err); draw(); });
  }
  // amounts and the yearly budget (Alan and Sir JC only)
  if (["menro", "payroll", "attendance"].includes(u.role)) {
    budgets = []; amounts = [];
    stopAmount = watchAmounts(x => { amounts = x; draw(true); }, bad("payrollAmounts"));
    stopBudget = watchBudgets(x => { budgets = x; draw(true); }, bad("payrollBudgets"));
  }
  // budget monitoring: budget lines and the expenses logged against them (Sir JC and Zeus only)
  if (["menro", "pr"].includes(u.role)) {
    budgetLines = []; budgetExpenses = [];
    stopBLines = watchBudgetLines(x => { budgetLines = x; draw(true); }, bad("budgetLines"));
    stopBExp = watchBudgetExpenses(x => { budgetExpenses = x; draw(true); }, bad("budgetExpenses"));
  }
  if (["menro", "tv"].includes(u.role)) stopFb = watchFeedbackFrom(new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" }).slice(0, 7) + "-01", x => { feedback = x; pushTv(); }, bad("feedback"));
  // only the staff accounts may read documents (see the Firestore rules); the TV, Zeus and Alan would get "insufficient permissions"
  if (["menro", "receiving", "approval", "archiving"].includes(u.role)) {
    stopDoc = watchDocuments(x => { documents = x; docsReady = true; refreshAlerts(); draw(true); }, bad("documents"));
  }
  stop = watchLetters(l => { letters = l; lettersReady = true; pushTv(); refreshAlerts(); draw(true); },
    err => { bad("letters")(err); main.innerHTML = `<section class="on"><p class="empty">Could not load the letters (${esc(err.code || err.message)}).</p></section>`; });
});

nav.onclick = e => {
  const t = e.target.closest(".nav-toggle");
  if (t) {                                                     // a section title: open or close that section
    const shut = t.parentElement.classList.toggle("shut");
    t.setAttribute("aria-expanded", String(!shut));
    alerts.repaint();                                          // a closed section shows a dot if something is waiting inside
    return;
  }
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