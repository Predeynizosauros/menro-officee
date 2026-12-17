// extras/tasks.js - the Tasks page. Sir JC makes a task, Jean monitors it, the assigned person does it,
// Sir JC checks it, Jean archives it. The rules and the saving live in core/tasks.js; this file only draws
// the page and connects the buttons.
//
// It is added to the sides of Sir JC, Jean, Jayson, CJ, Alan and Zeus. Each person only gets the tasks they may see
// (core/tasks.js watchTasks), so this page does not have to filter by person.
//
// A task can need a document (inspection letter, outgoing letter, activity report). Sir JC picks it when he makes the task.
// Jayson or CJ, the person the task is assigned to, then gets a button to make that document with the task attached.
import { page, esc } from "../core/ui.js";
import { ASSIGNEES, DOC_TYPES, STAGE_LABEL, canMove, isAssignee, waitingOn, holder, createTask, moveTask, addComment, deleteTask } from "../core/tasks.js";
import { startNew, openDoc } from "./inspection.js";
import { startOutgoing, openOutgoing } from "./outgoing.js";
import { startReport, openReport } from "./report.js";

const LATE_DAYS = 3;     // a task that stays this long (or longer) in one stage gets an amber age tag
const SHOW_MAX = 30;     // how many archived tasks to list

// the last message, so it is still there after the page redraws
const flash = { text: "", at: 0 };

// ---- small helpers ----
const hist = t => (Array.isArray(t.stageHistory) ? t.stageHistory : []);
const lastAt = t => { const h = hist(t); return (h.length ? h[h.length - 1].at : "") || t.updatedAt || t.createdAt || ""; };
const ms = s => { const n = new Date(s).getTime(); return isNaN(n) ? 0 : n; };
const when = s => {
  const d = new Date(s);
  return isNaN(d) ? "" : d.toLocaleString("en-PH", { timeZone: "Asia/Manila", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
};
const daysAt = t => Math.max(0, Math.floor((Date.now() - ms(lastAt(t))) / 864e5));

// ---- the buttons this person may press on this task right now ----
// Everything comes from canMove() in core/tasks.js, so the page and the rules always agree.
function actionsHtml(t, user) {
  const who = esc(t.assignedTo || "the assigned person");
  const btn = (act, text, cls = "") => `<button type="button" class="btn${cls}" data-act="${act}">${text}</button>`;
  let inner = "";
  if (canMove(t, "With assignee", user)) inner += btn("toAssignee", t.stage === "Returned" ? `Send back to ${who} to fix` : `Send to ${who}`);
  if (canMove(t, "For checking", user)) inner += btn("toCheck", "Send to Sir JC for checking", " alt");
  if (canMove(t, "Monitoring", user)) inner += btn("done", "Report done: send back to Approval");
  if (canMove(t, "Archived", user)) inner += btn("archive", "Archive");
  let box = "";
  if (canMove(t, "Returned", user)) box = `<label class="fl1">Note for ${who} (required if you send it back)<textarea data-note data-typed rows="2" maxlength="500"></textarea></label>`
    + `<div class="tk-btns">${btn("return", `Needs fixes: return it`, " alt")}${btn("okay", "Okay: send to Approval for archiving")}</div>`;
  else if (inner) box = `<div class="tk-btns">${inner}</div>`;
  return box;
}

// comments: the list, plus a box for the people who may write (not once the task is archived)
function commentsHtml(t, user) {
  const cs = Array.isArray(t.comments) ? t.comments : [];
  const list = cs.length
    ? `<ul class="tk-cl">${cs.map(c => `<li><b>${esc(c.by)}</b> <small>${esc(when(c.at))}</small><br>${esc(c.text)}</li>`).join("")}</ul>`
    : "";
  const may = t.stage !== "Archived" && (user.role === "menro" || user.role === "approval" || isAssignee(t, user));
  const box = may
    ? `<div class="tk-cbox"><textarea data-comment data-typed rows="2" maxlength="500" placeholder="Write a comment"></textarea><button type="button" class="btn alt" data-act="comment">Add comment</button></div>`
    : "";
  return list || box ? `<div class="tk-comments"><h4>Comments (${cs.length})</h4>${list}${box}</div>` : "";
}

// the "document needed" part of a card. Everyone who sees the task sees what is needed.
// Only Sir JC and the assigned Jayson or CJ get a button. Jean never does, so she cannot open the inspection letter.
function docHtml(t, user, docs) {
  if (!DOC_TYPES[t.docType]) return "";
  const name = DOC_TYPES[t.docType], low = name.toLowerCase();
  const d = docs.find(x => x.taskId === t.id);                     // the newest document linked to this task
  const maker = user.role === "archiving" && isAssignee(t, user);
  let btn = "";
  if (d && (maker || user.role === "menro")) btn = `<button type="button" class="btn alt" data-doc="open">Open the ${low}</button>`;
  else if (!d && maker && t.stage === "With assignee") btn = `<button type="button" class="btn" data-doc="new">Create the ${low}</button>`;
  return `<div class="tk-doc"><p>Document needed: <b>${esc(name)}</b>${d ? ` &middot; Made: ${esc(d.title || "Untitled")}` : ""}</p>${btn}</div>`;
}

function cardHtml(t, user, docs = []) {
  const days = daysAt(t), archived = t.stage === "Archived";
  const age = archived ? "" : days === 0 ? "Moved today" : days === 1 ? "1 day at this stage" : days + " days at this stage";
  const h = hist(t), ev = h[h.length - 1];
  const note = t.stageNote && (t.stage === "Returned" || t.stage === "With assignee")
    ? `<p class="tk-note"><b>Sir JC's note:</b> ${esc(t.stageNote)}</p>` : "";
  const last = ev && ev.from
    ? `<p class="tk-last">Last move: ${esc(ev.by)} sent it to "${esc(STAGE_LABEL[ev.to] || ev.to)}" on ${esc(when(ev.at))}.</p>` : "";
  const deleteButton = user.role === "menro"
    ? `<button type="button" class="btn alt lw-danger" data-act="delete">Delete task</button>` : "";
  return `<article class="tk-card" data-task="${esc(t.id)}" data-s="${esc(t.stage)}">
    <div class="tk-top" data-flag="${esc(t.id)}">
      <div class="tk-head"><div class="tk-title">${esc(t.title || "(no name)")}</div>
        <div class="tk-sub">Assigned to <b>${esc(t.assignedTo || "?")}</b> &middot; made by ${esc(t.createdBy || "?")} on ${esc(when(t.createdAt))}</div></div>
      <span class="tk-stg" data-s="${esc(t.stage)}">${esc(STAGE_LABEL[t.stage] || t.stage)}</span>
    </div>
    <div class="tk-meta"><span>With: <b>${archived ? "nobody (archived)" : esc(holder(t))}</b></span>${age ? `<span class="tk-age${days >= LATE_DAYS ? " late" : ""}">${age}</span>` : ""}</div>
    ${note}${last}${docHtml(t, user, docs)}${actionsHtml(t, user)}${commentsHtml(t, user)}
    ${deleteButton ? `<div class="tk-btns" style="margin-top:12px">${deleteButton}</div>` : ""}
  </article>`;
}

const section = (title, list, user, empty, docs) =>
  `<div class="tk-sec"><h3>${title} (${list.length})</h3>${list.length ? list.map(t => cardHtml(t, user, docs)).join("") : `<p class="empty">${empty}</p>`}</div>`;

const TO = { toAssignee: "With assignee", toCheck: "For checking", done: "Monitoring", return: "Returned", okay: "For archiving", archive: "Archived" };
const DONE = {
  toAssignee: t => `Sent to ${t.assignedTo}.`,
  toCheck: () => "Sent to Sir JC for checking.",
  done: () => "Report sent back to Approval.",
  return: t => `Returned with your note. Approval will send it to ${t.assignedTo}.`,
  okay: () => "Okay. It goes to Approval for archiving.",
  archive: () => "Task archived."
};
const failText = err =>
  err.message === "not-allowed-now" ? "That step is no longer available. Someone may have moved it already."
  : err.message === "need-note" ? "Please write a note first, so they know what to fix."
  : err.message === "no-title" ? "Please write the activity name first."
  : err.message === "no-assignee" ? "Please choose who the task is for."
  : err.message === "no-text" ? "Please write a comment first."
  : err.code === "permission-denied" ? "Your account is not allowed to do that."
  : "Could not do that (" + (err.code || err.message) + ").";

export const tasksPage = {
  id: "tasks",
  label: "Tasks",
  // while someone has typed something in a box, a live update must not redraw the page and erase it
  hold: () => Array.from(document.querySelectorAll("#main [data-typed]")).some(el => el.value.trim() !== ""),

  render(sec, { user, tasks = [], documents = [], go, redraw }) {
    const byOld = (a, b) => ms(lastAt(a)) - ms(lastAt(b));
    const byNew = (a, b) => ms(lastAt(b)) - ms(lastAt(a));
    const mine = tasks.filter(t => waitingOn(t, user)).sort(byOld);                              // oldest first, so late ones come first
    const rest = tasks.filter(t => !waitingOn(t, user) && t.stage !== "Archived").sort(byNew);
    const arch = tasks.filter(t => t.stage === "Archived").sort(byNew).slice(0, SHOW_MAX);

    const sub = user.role === "menro" ? "Make a task and send it to Approval. They follow it up until the report is ready for your check."
      : user.role === "approval" ? "Follow each task, send it to the assigned person, and pass the finished report to Sir JC."
      : "Tasks given to you. When your report is done, tap Report done and it goes back to Approval.";

    const form = user.role === "menro"
      ? `<div class="card"><h3>New task</h3><div class="tk-new">
           <label class="fl1">Activity name<input id="tkTitle" data-typed maxlength="120" placeholder="Example: Coastal clean-up report"></label>
           <label class="fl1">Assigned to<select id="tkWho"><option value="">Choose...</option>${ASSIGNEES.map(n => `<option value="${esc(n)}">${esc(n)}</option>`).join("")}</select></label>
           <label class="fl1">Document needed (optional)<select id="tkDoc"><option value="">No document</option>${Object.entries(DOC_TYPES).map(([k, n]) => `<option value="${k}">${esc(n)}</option>`).join("")}</select></label>
           <button type="button" class="btn" id="tkAdd">Send to Approval</button></div></div>`
      : "";
    const msg = Date.now() - flash.at < 8000 && flash.text ? `<p class="tk-msg" role="status">${esc(flash.text)}</p>` : "";

    page(sec, "Tasks", sub, msg + form
      + section("Waiting for you", mine, user, "Nothing is waiting for you right now.", documents)
      + section("In progress", rest, user, "No other tasks in progress.", documents)
      + (arch.length ? section("Archived", arch, user, "", documents) : ""));

    const say = text => { flash.text = text; flash.at = Date.now(); };

    // ---- Sir JC: make a new task ----
    const add = sec.querySelector("#tkAdd");
    if (add) add.onclick = async () => {
      const title = sec.querySelector("#tkTitle").value, who = sec.querySelector("#tkWho").value, docType = sec.querySelector("#tkDoc").value;
      add.disabled = true;
      try { await createTask({ title, assignedTo: who, docType }, user); }
      catch (err) { add.disabled = false; say(failText(err)); redraw(); return; }
      say("Task made and sent to Approval.");
      redraw();
    };

    // ---- the buttons on the cards ----
    sec.addEventListener("click", async e => {
      // Create / Open the document that belongs to the task (Sir JC, or the assigned Jayson or CJ)
      const docBtn = e.target.closest("[data-doc]");
      if (docBtn && sec.contains(docBtn)) {
        const tk = tasks.find(x => x.id === docBtn.closest("[data-task]")?.dataset.task);
        if (!tk || !DOC_TYPES[tk.docType]) return;
        const found = documents.find(x => x.taskId === tk.id);
        if (docBtn.dataset.doc === "open") {
          if (!found) return;
          ({ inspection: openDoc, outgoing: openOutgoing, report: openReport })[tk.docType](found);
        } else {
          ({ inspection: () => startNew(user, null, tk), outgoing: () => startOutgoing(null, tk), report: () => startReport(null, null, tk) })[tk.docType]();
        }
        go(tk.docType);                                              // the page ids are "inspection", "outgoing" and "report"
        return;
      }

      const b = e.target.closest("[data-act]");
      if (!b || !sec.contains(b)) return;
      const card = b.closest("[data-task]"), t = card && tasks.find(x => x.id === card.dataset.task), act = b.dataset.act;
      if (!t) return;
      const buttons = card.querySelectorAll("button");

      if (act === "comment") {
        const box = card.querySelector("[data-comment]");
        if (!box.value.trim()) { say("Please write a comment first."); redraw(); return; }
        buttons.forEach(x => { x.disabled = true; });
        try { await addComment(t, box.value, user); }
        catch (err) { buttons.forEach(x => { x.disabled = false; }); say(failText(err)); redraw(); return; }
        box.value = "";
        say("Comment added.");
        redraw();
        return;
      }

      if (act === "delete") {
        if (!confirm("Move this task to Trash? You can restore it for 30 days.")) return;
        buttons.forEach(x => { x.disabled = true; });
        try { await deleteTask(t, user); }
        catch (err) {
          console.error("Could not move task to Trash:", err);
          buttons.forEach(x => { x.disabled = false; });
          const message = document.createElement("p");
          message.className = "tk-msg";
          message.setAttribute("role", "alert");
          message.textContent = err.code === "permission-denied"
            ? "Firestore rules blocked moving this task to Trash. Check the taskFlow update rules."
            : failText(err);
          card.appendChild(message);
          return;
        }
        say("Task moved to Trash.");
        redraw();
        return;
      }

      if (!TO[act]) return;
      const note = (card.querySelector("[data-note]") || {}).value || "";
      if (act === "return" && !note.trim()) { say("Please write a note for " + t.assignedTo + " first, so they know what to fix."); redraw(); return; }
      if (act === "archive" && !confirm("Archive this task? It moves to the Archived list.")) return;
      buttons.forEach(x => { x.disabled = true; });
      try { await moveTask(t, TO[act], user, note); }
      catch (err) { buttons.forEach(x => { x.disabled = false; }); say(failText(err)); redraw(); return; }
      card.querySelectorAll("[data-typed]").forEach(x => { x.value = ""; });
      say(DONE[act](t));
      redraw();
    });
  }
};