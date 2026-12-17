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
import { photoStore } from "../core/photostore.js";
import { compressImage, errText, MAX_PHOTOS } from "../core/images.js";
import { takePhoto } from "../core/camera.js";
import { startNew, openDoc } from "./inspection.js";
import { startOutgoing, openOutgoing } from "./outgoing.js";
import { startReport, openReport } from "./report.js";

const LATE_DAYS = 3;     // a task that stays this long (or longer) in one stage gets an amber age tag
const SHOW_MAX = 30;     // how many archived tasks to list
const FEW_COMMENTS = 3;  // how many of the newest comments each card shows before "Show earlier"
const taskPhotos = photoStore("taskPhotos");

// the last message, so it is still there after the page redraws
const flash = { text: "", at: 0 };

// which tasks have their older comments opened, so it stays that way after the page redraws
const openComments = new Set();

// NEW: which tab is showing ("mine", "rest" or "arch"). Empty until the first time the page is drawn.
let tab = "";

// NEW: cards the person opened or closed by hand (task id -> true/false).
// A card with no entry here uses its default: open if it is waiting for you, closed if not.
const cardState = new Map();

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
// Only the newest FEW_COMMENTS show at first. The older ones are still in the page but hidden
// (class "old"), and the "Show earlier" button reveals them without redrawing anything.
function commentsHtml(t, user) {
  const cs = Array.isArray(t.comments) ? t.comments : [];
  const older = Math.max(0, cs.length - FEW_COMMENTS);
  const open = openComments.has(t.id);
  const closedLabel = "Show " + older + " earlier comment" + (older === 1 ? "" : "s");
  const list = cs.length
    ? `<ul class="tk-cl${open ? " open" : ""}">${cs.map((c, i) => `<li${i < older ? ` class="old"` : ""}><b>${esc(c.by)}</b> <small>${esc(when(c.at))}</small><br>${esc(c.text)}</li>`).join("")}</ul>`
      + (older ? `<button type="button" class="tk-more" data-act="more" data-label="${closedLabel}">${open ? "Show fewer comments" : closedLabel}</button>` : "")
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

function photosHtml(t, user) {
  const mayManage = t.stage !== "Archived"
    && (user.role === "menro" || user.role === "approval" || isAssignee(t, user));
  return `<div class="tk-photos">
    <div class="tk-photos-head"><h4>Photos</h4><span class="tk-photo-count" data-photo-count="${esc(t.id)}"></span></div>
    <div class="tk-photo-grid" data-task-photos="${esc(t.id)}"><p class="empty">Loading photos...</p></div>
    ${mayManage ? `<div class="dctl">
      <button type="button" class="btn alt" data-task-photo="file">Upload photo</button>
      <button type="button" class="btn alt" data-task-photo="camera">Take a photo</button>
      <input type="file" data-task-file accept="image/*" multiple hidden>
      <p class="note tk-photo-msg" data-photo-msg="${esc(t.id)}" role="status"></p>
    </div>` : ""}
  </div>`;
}

// NEW: the card is now a slim header row (always visible) plus a body that opens and closes.
// The body is still in the page when closed (just hidden), so photos keep loading and anything
// someone has typed in a comment box is not lost.
function cardHtml(t, user, docs = [], waiting = false) {
  const days = daysAt(t), archived = t.stage === "Archived";
  const age = archived ? "" : days === 0 ? "Moved today" : days === 1 ? "1 day at this stage" : days + " days at this stage";
  const h = hist(t), ev = h[h.length - 1];
  const note = t.stageNote && (t.stage === "Returned" || t.stage === "With assignee")
    ? `<p class="tk-note"><b>Sir JC's note:</b> ${esc(t.stageNote)}</p>` : "";
  const last = ev && ev.from
    ? `<p class="tk-last">Last move: ${esc(ev.by)} sent it to "${esc(STAGE_LABEL[ev.to] || ev.to)}" on ${esc(when(ev.at))}.</p>` : "";
  const deleteButton = user.role === "menro"
    ? `<button type="button" class="btn alt lw-danger" data-act="delete">Delete task</button>` : "";
  const nComments = Array.isArray(t.comments) ? t.comments.length : 0;
  const open = cardState.has(t.id) ? cardState.get(t.id) : waiting;      // waiting for you = open by default
  return `<article class="tk-card${open ? " open" : ""}" data-task="${esc(t.id)}" data-s="${esc(t.stage)}">
    <div class="tk-top" data-flag="${esc(t.id)}" data-toggle role="button" tabindex="0" aria-expanded="${open}">
      <div class="tk-head"><div class="tk-title">${esc(t.title || "(no name)")}</div>
        <div class="tk-sub">Assigned to <b>${esc(t.assignedTo || "?")}</b></div></div>
      <span class="tk-stg" data-s="${esc(t.stage)}">${esc(STAGE_LABEL[t.stage] || t.stage)}</span>
      <span class="tk-chev" aria-hidden="true"></span>
    </div>
    <div class="tk-meta"><span>With: <b>${archived ? "nobody (archived)" : esc(holder(t))}</b></span>${age ? `<span class="tk-age${days >= LATE_DAYS ? " late" : ""}">${age}</span>` : ""}${nComments ? `<span class="tk-cc">\u{1F4AC} ${nComments}</span>` : ""}</div>
    <div class="tk-body">
      <p class="tk-by">Made by ${esc(t.createdBy || "?")} on ${esc(when(t.createdAt))}</p>
      ${note}${last}${docHtml(t, user, docs)}${photosHtml(t, user)}${actionsHtml(t, user)}${commentsHtml(t, user)}
      ${deleteButton ? `<div class="tk-btns" style="margin-top:12px">${deleteButton}</div>` : ""}
    </div>
  </article>`;
}

// NEW: the tab buttons, with a count on each
const TABS = [["mine", "Waiting for you"], ["rest", "In progress"], ["arch", "Archived"]];
const tabsHtml = (counts, active) =>
  `<div class="tk-tabs" role="tablist">${TABS.map(([k, name]) =>
    `<button type="button" role="tab" class="tk-tab${k === active ? " on" : ""}" data-tab="${k}" aria-selected="${k === active}">${name}<b>${counts[k]}</b></button>`).join("")}</div>`;

// NEW: one list per tab. All three are drawn, only the active one is shown.
const panel = (key, list, user, empty, docs, active) =>
  `<div class="tk-panel${active ? " on" : ""}" data-panel="${key}">${list.length ? list.map(t => cardHtml(t, user, docs, key === "mine")).join("") : `<p class="empty">${empty}</p>`}</div>`;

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

    // NEW: the first time, open on "Waiting for you" if there is something there, otherwise "In progress"
    if (!TABS.some(([k]) => k === tab)) tab = mine.length ? "mine" : "rest";

    const sub = user.role === "menro" ? "Make a task and send it to Approval. They follow it up until the report is ready for your check."
      : user.role === "approval" ? "Follow each task, send it to the assigned person, and pass the finished report to Sir JC."
      : "Tasks given to you. When your report is done, tap Report done and it goes back to Approval.";

    const form = user.role === "menro"
      ? `<div class="card"><h3>New task</h3><div class="tk-new">
           <label class="fl1">Activity name<input id="tkTitle" data-typed maxlength="120" placeholder="Example: Coastal clean-up report"></label>
           <label class="fl1">Assigned to<select id="tkWho"><option value="">Choose...</option>${ASSIGNEES.map(n => `<option value="${esc(n)}">${esc(n)}</option>`).join("")}</select></label>
           <label class="fl1">Document needed (optional)<select id="tkDoc"><option value="">No document</option>${Object.entries(DOC_TYPES).map(([k, n]) => `<option value="${k}">${esc(n)}</option>`).join("")}</select></label>
           <div class="fl1"><span style="display:block;margin-bottom:5px;color:#68756c;font-size:12px;font-weight:550">Photos (optional)</span>
             <div class="dctl" style="margin:0"><button type="button" class="btn alt" id="tkPhotoFile">Upload photo</button><button type="button" class="btn alt" id="tkPhotoCam">Take a photo</button><input type="file" id="tkFile" accept="image/*" multiple hidden></div>
             <div id="tkThumbs" class="tk-photo-grid tk-photo-grid-create"></div><p class="note" id="tkPhotoMsg" role="status"></p>
           </div>
           <button type="button" class="btn" id="tkAdd">Send to Approval</button></div></div>`
      : "";
    const msg = Date.now() - flash.at < 8000 && flash.text ? `<p class="tk-msg" role="status">${esc(flash.text)}</p>` : "";

    // NEW: tabs plus three lists, instead of three long sections stacked on the page
    page(sec, "Tasks", sub, msg + form
      + tabsHtml({ mine: mine.length, rest: rest.length, arch: arch.length }, tab)
      + panel("mine", mine, user, "Nothing is waiting for you right now.", documents, tab === "mine")
      + panel("rest", rest, user, "No other tasks in progress.", documents, tab === "rest")
      + panel("arch", arch, user, "Nothing has been archived yet.", documents, tab === "arch"));

    const say = text => { flash.text = text; flash.at = Date.now(); };

    const showLoadedPhotos = (taskId, list, mayManage) => {
      const grid = sec.querySelector(`[data-task-photos="${CSS.escape(taskId)}"]`);
      const count = sec.querySelector(`[data-photo-count="${CSS.escape(taskId)}"]`);
      if (count) count.textContent = list.length ? `${list.length} / ${MAX_PHOTOS}` : "";
      if (!grid) return;
      grid.innerHTML = list.length
        ? list.map(p => `<figure class="tk-photo"><img src="${p.data}" alt="Task photo ${p.n}" title="Click to enlarge">${mayManage ? `<button type="button" class="tk-act" data-task-photo-remove="${p.n}">Remove</button>` : ""}</figure>`).join("")
        : '<p class="empty">No photos yet.</p>';
      grid.querySelectorAll("img").forEach(img => {
        img.onclick = () => {
          const lb = document.createElement("div");
          lb.className = "lbox";
          lb.innerHTML = `<img src="${img.src}" alt="">`;
          lb.onclick = () => lb.remove();
          document.body.appendChild(lb);
        };
      });
    };

    tasks.forEach(t => {
      const mayManage = t.stage !== "Archived"
        && (user.role === "menro" || user.role === "approval" || isAssignee(t, user));
      const cached = taskPhotos.cache.get(t.id);
      if (cached) showLoadedPhotos(t.id, cached, mayManage);
      else taskPhotos.get(t.id).then(list => {
        taskPhotos.cache.set(t.id, list);
        if (sec.isConnected) showLoadedPhotos(t.id, list, mayManage);
      }).catch(err => {
        const grid = sec.querySelector(`[data-task-photos="${CSS.escape(t.id)}"]`);
        if (grid) grid.innerHTML = `<p class="empty">Could not load photos (${esc(errText(err))}).</p>`;
      });
    });

    const creationPics = [];
    const drawCreationPics = () => {
      const thumbs = sec.querySelector("#tkThumbs");
      if (thumbs) thumbs.innerHTML = creationPics.map((p, i) =>
        `<figure class="tk-photo"><img src="${URL.createObjectURL(p)}" alt=""><button type="button" class="tk-act" data-tk-photo-remove="${i}">Remove</button></figure>`
      ).join("");
    };
    const creationFile = sec.querySelector("#tkFile");
    const creationMsg = sec.querySelector("#tkPhotoMsg");
    if (creationFile) {
      sec.querySelector("#tkPhotoFile").onclick = () => creationFile.click();
      creationFile.onchange = () => {
        if (!creationMsg) return;
        creationMsg.textContent = "";
        for (const file of [...creationFile.files]) {
          if (creationPics.length >= MAX_PHOTOS) { creationMsg.textContent = `Up to ${MAX_PHOTOS} photos per task.`; break; }
          creationPics.push(file);
        }
        creationFile.value = "";
        drawCreationPics();
      };
    }
    if (sec.querySelector("#tkPhotoCam")) sec.querySelector("#tkPhotoCam").onclick = async () => {
      try {
        if (creationPics.length >= MAX_PHOTOS) { creationMsg.textContent = `Up to ${MAX_PHOTOS} photos per task.`; return; }
        const blob = await takePhoto();
        if (blob) { creationPics.push(blob); creationMsg.textContent = ""; drawCreationPics(); }
      } catch (err) { creationMsg.textContent = err.message || errText(err); }
    };

    // ---- Sir JC: make a new task ----
    const add = sec.querySelector("#tkAdd");
    if (add) add.onclick = async () => {
      const title = sec.querySelector("#tkTitle").value, who = sec.querySelector("#tkWho").value, docType = sec.querySelector("#tkDoc").value;
      add.disabled = true;
      let taskId = "";
      try {
        taskId = await createTask({ title, assignedTo: who, docType }, user);
        let photoFailed = "";
        for (const file of creationPics) {
          try { await taskPhotos.add(taskId, await compressImage(file), user); }
          catch (err) { photoFailed = errText(err); break; }
        }
        if (photoFailed) say("Task made, but a photo could not be saved (" + photoFailed + ").");
        else say(creationPics.length ? "Task and photos sent to Approval." : "Task made and sent to Approval.");
      }
      catch (err) { add.disabled = false; say(failText(err)); redraw(); return; }
      redraw();
    };

    // NEW: open or close one card. It only flips a class (no redraw), so typing is never lost.
    // The "tkUi" mark on the event makes sure it happens once, even if the page was drawn more than once.
    const flip = (e, head) => {
      if (e.tkUi) return;
      e.tkUi = true;
      const card = head.closest("[data-task]");
      if (!card) return;
      const open = !card.classList.contains("open");
      card.classList.toggle("open", open);
      head.setAttribute("aria-expanded", String(open));
      cardState.set(card.dataset.task, open);
    };
    sec.addEventListener("keydown", e => {
      if (e.key !== "Enter" && e.key !== " ") return;
      const head = e.target.closest("[data-toggle]");
      if (!head || e.target !== head || !sec.contains(head)) return;
      e.preventDefault();
      flip(e, head);
    });

    // ---- the buttons on the cards ----
    sec.addEventListener("click", async e => {
      // NEW: switch tab (no redraw, it only changes which list is showing)
      const tabBtn = e.target.closest("[data-tab]");
      if (tabBtn && sec.contains(tabBtn)) {
        if (e.tkUi) return;
        e.tkUi = true;
        tab = tabBtn.dataset.tab;
        sec.querySelectorAll(".tk-tab").forEach(b => {
          const on = b.dataset.tab === tab;
          b.classList.toggle("on", on);
          b.setAttribute("aria-selected", String(on));
        });
        sec.querySelectorAll(".tk-panel").forEach(p => p.classList.toggle("on", p.dataset.panel === tab));
        return;
      }

      // NEW: click on a card's header row to open or close it
      const head = e.target.closest("[data-toggle]");
      if (head && sec.contains(head)) { flip(e, head); return; }

      const tkPhotoRemove = e.target.closest("[data-tk-photo-remove]");
      if (tkPhotoRemove) {
        creationPics.splice(+tkPhotoRemove.dataset.tkPhotoRemove, 1);
        drawCreationPics();
        return;
      }

      const taskPhotoButton = e.target.closest("[data-task-photo]");
      if (taskPhotoButton) {
        const card = taskPhotoButton.closest("[data-task]");
        if (!card) return;
        if (taskPhotoButton.dataset.taskPhoto === "file") {
          card.querySelector("[data-task-file]").click();
        } else {
          const t = tasks.find(x => x.id === card.dataset.task);
          if (!t) return;
          const msg = card.querySelector(`[data-photo-msg="${CSS.escape(t.id)}"]`);
          try {
            const blob = await takePhoto();
            if (!blob) return;
            if (!taskPhotos.cache.has(t.id)) taskPhotos.cache.set(t.id, await taskPhotos.get(t.id));
            if ((taskPhotos.cache.get(t.id) || []).length >= MAX_PHOTOS) {
              if (msg) msg.textContent = `Up to ${MAX_PHOTOS} photos per task.`;
              return;
            }
            if (msg) msg.textContent = "Saving...";
            await taskPhotos.add(t.id, await compressImage(blob), user);
            showLoadedPhotos(t.id, taskPhotos.cache.get(t.id) || [], true);
            if (msg) msg.textContent = "Photo saved.";
          } catch (err) {
            if (msg) msg.textContent = errText(err);
          }
        }
        return;
      }

      const taskPhotoRemove = e.target.closest("[data-task-photo-remove]");
      if (taskPhotoRemove) {
        const card = taskPhotoRemove.closest("[data-task]");
        const t = card && tasks.find(x => x.id === card.dataset.task);
        if (!t || !confirm("Remove this photo?")) return;
        const msg = card.querySelector(`[data-photo-msg="${CSS.escape(t.id)}"]`);
        try {
          await taskPhotos.remove(t.id, +taskPhotoRemove.dataset.taskPhotoRemove);
          showLoadedPhotos(t.id, taskPhotos.cache.get(t.id) || [], true);
          if (msg) msg.textContent = "Photo removed.";
        } catch (err) {
          if (msg) msg.textContent = errText(err);
        }
        return;
      }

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

      // "Show earlier comments" / "Show fewer comments". It only flips a class, so nothing redraws
      // and anything someone is typing stays put.
      if (act === "more") {
        const ul = card.querySelector(".tk-cl");
        if (!ul) return;
        const open = ul.classList.toggle("open");
        if (open) openComments.add(t.id); else openComments.delete(t.id);
        b.textContent = open ? "Show fewer comments" : b.dataset.label;
        return;
      }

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
      cardState.delete(t.id);                                        // NEW: after a move, the card goes back to its default (open if it is waiting for you)
      say(DONE[act](t));
      redraw();
    });

    sec.addEventListener("change", async e => {
      const input = e.target.closest("[data-task-file]");
      if (!input || !sec.contains(input)) return;
      const card = input.closest("[data-task]");
      const t = card && tasks.find(x => x.id === card.dataset.task);
      if (!t) return;
      const msg = card.querySelector(`[data-photo-msg="${CSS.escape(t.id)}"]`);
      const files = [...input.files];
      input.value = "";
      if (!taskPhotos.cache.has(t.id)) taskPhotos.cache.set(t.id, await taskPhotos.get(t.id));
      for (const file of files) {
        if ((taskPhotos.cache.get(t.id) || []).length >= MAX_PHOTOS) {
          if (msg) msg.textContent = `Up to ${MAX_PHOTOS} photos per task.`;
          break;
        }
        try {
          if (msg) msg.textContent = "Saving...";
          await taskPhotos.add(t.id, await compressImage(file), user);
          showLoadedPhotos(t.id, taskPhotos.cache.get(t.id) || [], true);
          if (msg) msg.textContent = "Photo saved.";
        } catch (err) {
          if (msg) msg.textContent = errText(err);
          break;
        }
      }
    });
  }
};