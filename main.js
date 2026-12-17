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
import { watchPayrolls, watchAmounts, watchPayrollLines } from "./core/payroll.js";
import { watchBudgetLines, watchBudgetExpenses } from "./core/budget.js";
import { watchInventory, watchTrucks } from "./core/inventory.js";
import { watchTasks } from "./core/tasks.js";                                   // NEW
import { messagesPage, resetMessaging } from "./extras/messages.js";
import { watchUnreadMessages } from "./core/messages.js";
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
  receiving: [["Letters", ["new", "all"]]],
  approval: [["Letter review", ["new", "fwd", "all", "archive", "track"]], ["Office", ["sched", "tasks"]]],                                   // NEW: tasks
  archiving: [["Document workflow", ["ready", "inspection", "track", "outgoing", "report"]], ["Records", ["docs", "archive"]], ["Monitoring", ["nests", "inventory"]], ["Tasks", ["tasks"]]],   // NEW: Tasks group
  menro: [["Letters", ["dash", "final", "all", "archive", "track"]], ["Office", ["sched", "tasks", "pr", "nests", "inventory", "payroll", "budget", "tv", "trash"]], ["Documents", ["docs", "inspection", "outgoing", "report", "signatories"]], ["Staff", ["att", "workers", "summary"]]],   // NEW: tasks
  tv: [["Display", ["tv"]]],
  pr: [["Purchasing", ["pr"]], ["Budget", ["budget"]], ["Tasks", ["tasks"]]],                                                               // NEW: Tasks group
  attendance: [["Staff", ["att", "workers", "summary"]], ["Payroll", ["payroll"]]],
  payroll: [["Payroll", ["payroll", "trash"]], ["Tasks", ["tasks"]]]                                                                                 // NEW: Tasks group
};
Object.keys(SIDES).filter(role => role !== "tv").forEach(role => {
  SIDES[role].pages.push(messagesPage);
  NAV_GROUPS[role].push(["Messaging", ["messages"]]);
});
// sections that start closed (by title). Roles not listed here start with everything open.
const START_SHUT = { menro: ["Documents", "Staff"] };
// CJ has the same side as Jayson, but no nest monitoring and no inventory. The Firestore rules block it too.
const HIDE_FOR = { "cj@menro.test": ["nests", "inventory", "archive"] };
const hiddenFor = u => HIDE_FOR[(u.email || "").toLowerCase()] || [];
// NEW: which roles load the letters and the documents (the Firestore rules do not let Zeus or Alan read them).
// A role that never loads them counts as "ready" from the start, so its alerts do not wait for something that never comes.
const LETTER_ROLES = ["menro", "receiving", "approval", "archiving", "tv"];
const DOC_ROLES = ["menro", "receiving", "approval", "archiving"];
// NEW: which roles load the task flow
const TASK_ROLES = ["menro", "approval", "archiving", "pr", "payroll"];
// When a live listener fails, this prints WHICH one it was (for example "BLOCKED: nests permission-denied").
const bad = name => err => console.error("BLOCKED:", name, err && (err.code || err.message));
const nav = document.getElementById("nav"), main = document.getElementById("main"), who = document.getElementById("who"), box = document.getElementById("loginBox");
let me = null, letters = [], events = [], documents = [], prs = [], nests = [], workers = [], payrolls = [], amounts = [], payrollLines = [], payrollError = "", budgetLines = [], budgetExpenses = [], feedback = [], stopWork = null, stopPayroll = null, stopAmount = null, stopPLines = null, stopBLines = null, stopBExp = null, stopNest = null, stopEv = null, stopDoc = null, stopPr = null, stop = null, stopMessageUnread = null, page = null, openId = null, lastId = null, lettersReady = false, docsReady = false;
let inventory = [], trucks = [], stopInv = null, stopTruck = null;
let tasks = [], stopTask = null, tasksReady = false;                              // NEW

const pushTv = () => tvUpdate({ letters, events, prs, nests, feedback, payrolls });
const go = id => { page = SIDES[me.role].pages.find(p => p.id === id) || page; openId = null; draw(); window.scrollTo(0, 0); };
// "something is waiting for you": numbers in the sidebar, a pop-up for new things (see core/alerts.js)
const alerts = createAlerts({ nav, go: id => go(id) });
// NEW: the tasks are passed along only once they have loaded (alerts.js leaves a list out until it has)
const refreshAlerts = () => {
  if (!me || !lettersReady || !docsReady) return;
  alerts.update(me, letters, documents, tasksReady ? { tasks } : undefined);
};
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
    const context = { user: me, letters, events, documents, prs, nests, workers, payrolls, amounts, payrollLines, payrollError, budgetLines, budgetExpenses, feedback, inventory, trucks, tasks, go };   // NEW: tasks
    context.onPayrollCreated = batch => { payrolls = [batch, ...payrolls.filter(item => item.id !== batch.id)]; context.payrolls = payrolls; };
    context.onPayrollDeleted = batch => {
      payrolls = payrolls.filter(item => item.id !== batch.id);
      amounts = amounts.filter(item => item.id !== batch.id);
      context.payrolls = payrolls;
      context.amounts = amounts;
      pushTv();
    };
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
  resetMessaging();
  if (stop) { stop(); stop = null; }
  if (stopMessageUnread) { stopMessageUnread(); stopMessageUnread = null; }
  if (stopEv) { stopEv(); stopEv = null; }
  if (stopDoc) { stopDoc(); stopDoc = null; }
  if (stopPr) { stopPr(); stopPr = null; }
  if (stopNest) { stopNest(); stopNest = null; }
  if (stopInv) { stopInv(); stopInv = null; }
  if (stopTruck) { stopTruck(); stopTruck = null; }
  if (stopTask) { stopTask(); stopTask = null; }                                  // NEW
  if (stopWork) { stopWork(); stopWork = null; }
  if (stopPayroll) { stopPayroll(); stopPayroll = null; }
  if (stopAmount) { stopAmount(); stopAmount = null; }
  if (stopPLines) { stopPLines(); stopPLines = null; }
  if (stopBLines) { stopBLines(); stopBLines = null; }
  if (stopBExp) { stopBExp(); stopBExp = null; }
  alerts.reset(); lettersReady = false; docsReady = false; tasksReady = false; payrollLines = [];
  closeTV(); document.body.classList.toggle("tv-only", !!u && u.role === "tv");
  me = u; box.hidden = !!u;
  if (!u) { nav.innerHTML = ""; main.innerHTML = ""; who.innerHTML = ""; letters = []; documents = []; payrolls = []; amounts = []; payrollError = ""; budgetLines = []; budgetExpenses = []; inventory = []; trucks = []; tasks = []; return; }   // NEW: tasks = []
  console.log("Logged in as:", u.email, "| role:", u.role);      // helps to check that the TV account really has the tv role
  lettersReady = !LETTER_ROLES.includes(u.role); docsReady = !DOC_ROLES.includes(u.role);      // NEW: see LETTER_ROLES above
  const side = SIDES[u.role];
  nav.innerHTML = navMarkup(u.role, side.pages, hiddenFor(u));
  page = side.pages[0]; openId = null; lastId = null;
  who.innerHTML = `<small>Logged in</small><span>${esc(u.name)} &middot; ${esc(u.label)}</span><button type="button" class="lo">Log out</button>`;
  who.querySelector(".lo").onclick = logout;
  draw();
  if (u.role !== "tv") {
    stopMessageUnread = watchUnreadMessages(u, list => {
      alerts.updateMessages(list);
    }, bad("messages"));
  }
  if (["menro", "archiving"].includes(u.role)) loadSigDefaults();      // the default signatures for new documents
  stopEv = watchEvents(e => { events = e; pushTv(); draw(true); }, bad("events"));
  if (["menro", "pr", "tv"].includes(u.role)) stopPr = watchPRs(x => { prs = x; pushTv(); draw(true); }, bad("purchaseRequests"));
  if (["menro", "archiving", "tv"].includes(u.role) && !hiddenFor(u).includes("nests")) stopNest = watchNests(x => { nests = x; pushTv(); draw(true); }, bad("nests"));
  // inventory and trucks (Jayson and Sir JC only, CJ is blocked)
  if (["menro", "archiving"].includes(u.role) && !hiddenFor(u).includes("inventory")) {
    stopInv = watchInventory(x => { inventory = x; draw(true); }, bad("inventoryItems"));
    stopTruck = watchTrucks(x => { trucks = x; draw(true); }, bad("trucks"));
  }
  // NEW: the task flow. Sir JC and the approval accounts get every task; Jayson, CJ, Alan and Zeus only the ones given to them (see core/tasks.js)
  if (TASK_ROLES.includes(u.role)) {
    tasks = [];
    stopTask = watchTasks(u, x => { tasks = x; tasksReady = true; refreshAlerts(); draw(true); }, bad("taskFlow"));
  }
  if (["menro", "attendance"].includes(u.role)) stopWork = watchWorkers(x => { workers = x; draw(true); }, bad("workers"));
  // payroll batches (the TV can see where each one is, never the amounts)
  if (["menro", "payroll", "attendance", "tv"].includes(u.role)) {
    payrolls = []; payrollError = "";
    stopPayroll = watchPayrolls(x => { payrolls = x; payrollError = ""; pushTv(); draw(true); }, err => { payrollError = err.code || err.message; bad("payrollTracking")(err); draw(); });
  }
  // payroll amounts (Alan and Sir JC only)
  if (["menro", "payroll", "attendance"].includes(u.role)) {
    amounts = [];
    stopAmount = watchAmounts(x => { amounts = x; draw(true); }, bad("payrollAmounts"));
  }
  if (u.role === "payroll") {
    stopPLines = watchPayrollLines(x => { payrollLines = x; draw(true); }, bad("budgetLines (payroll)"));
  }
  // budget monitoring: budget lines and the expenses logged against them (Sir JC and Zeus only)
  if (["menro", "pr"].includes(u.role)) {
    budgetLines = []; budgetExpenses = [];
    stopBLines = watchBudgetLines(x => { budgetLines = x; draw(true); }, bad("budgetLines"));
    stopBExp = watchBudgetExpenses(x => { budgetExpenses = x; draw(true); }, bad("budgetExpenses"));
  }
  // only the staff accounts may read documents (see the Firestore rules); the TV, Zeus and Alan would get "insufficient permissions"
  if (DOC_ROLES.includes(u.role)) {
    stopDoc = watchDocuments(x => { documents = x; docsReady = true; refreshAlerts(); draw(true); }, bad("documents"));
  }
  // NEW: only the roles that may read letters listen to them. Zeus and Alan are blocked by the rules, and a blocked
  // listener would put the "Could not load the letters" message over their pages.
  if (LETTER_ROLES.includes(u.role)) stop = watchLetters(l => { letters = l; lettersReady = true; pushTv(); refreshAlerts(); draw(true); },
    err => { bad("letters")(err); main.innerHTML = `<section class="on"><p class="empty">Could not load the letters (${esc(err.code || err.message)}).</p></section>`; });
  refreshAlerts();      // NEW: for roles that wait for neither letters nor documents (Alan, Zeus)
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