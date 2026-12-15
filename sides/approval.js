// sides/approval.js - Jean (Sir JC's secretary): look over new letters, forward them to MENRO,
// track and change who has each letter, and archive letters that are Done.
import { page, lettersTable } from "../core/ui.js";
import { isForwarded } from "../core/letters.js";
import { schedulePage } from "../extras/schedule.js";
import { trackPage } from "../extras/track.js";
import { tasksPage } from "../extras/tasks.js";

const live = l => l.status !== "Archive";
const TABS = [
  { id: "new", label: "New", title: "New letters", sub: "Open a letter to look it over, then forward it to MENRO.", f: l => live(l) && !isForwarded(l) && l.status === "For Review" },
  { id: "fwd", label: "Forwarded to MENRO", title: "Forwarded to MENRO", sub: "Waiting for Sir JC's review.", f: l => live(l) && isForwarded(l) },
  { id: "all", label: "All letters", title: "All letters", sub: "Open a letter to change who has it. When it is Done, you can authorize the Archive.", f: live },
  { id: "archive", label: "Archive", title: "Archive", sub: "Letters you authorized for the archive.", f: l => l.status === "Archive" }
];
export const pages = TABS.map(t => ({ id: t.id, label: t.label, render: (sec, { letters }) => {
  const list = letters.filter(t.f);
  page(sec, t.title + " (" + list.length + ")", t.sub, `<div class="card">${lettersTable(list)}</div>`);
} }));
pages.push(schedulePage);
pages.push(trackPage);
pages.push(tasksPage);
// Jean can follow the inspection letters in the tracker, but she does not open the full letter,
// so the inspection form page is not added to her side.