// sides/approval.js - Jean: review new letters, assign someone, forward to MENRO.
import { schedulePage } from "../extras/schedule.js";
import { page, lettersTable } from "../core/ui.js";
import { isForwarded } from "../core/letters.js";

const live = l => l.status !== "Archive";
const isNew = l => live(l) && !isForwarded(l) && l.status === "For Review" && (l.holder || "Unassigned") === "Unassigned";
const TABS = [
  { id: "new",  label: "New",                title: "New letters",        sub: "Just registered. Open one to review it and assign someone.", f: isNew },
  { id: "wait", label: "Awaiting review",    title: "Awaiting review",    sub: "Assigned or in progress. Forward to MENRO when review is done.", f: l => live(l) && !isForwarded(l) && !isNew(l) },
  { id: "fwd",  label: "Forwarded to MENRO", title: "Forwarded to MENRO", sub: "Waiting for Sir JC's final review.", f: l => live(l) && isForwarded(l) }
];
export const pages = TABS.map(t => ({ id: t.id, label: t.label, render: (sec, { letters }) => {
  const list = letters.filter(t.f);
  page(sec, t.title + " (" + list.length + ")", t.sub, `<div class="card">${lettersTable(list)}</div>`);
} }));
pages.push(schedulePage);