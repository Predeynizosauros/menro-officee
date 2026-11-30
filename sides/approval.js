// sides/approval.js - Jean: look over new letters and forward them to MENRO. She does not assign or change status.
import { page, lettersTable } from "../core/ui.js";
import { isForwarded } from "../core/letters.js";
import { schedulePage } from "../extras/schedule.js";

const live = l => l.status !== "Archive";
const TABS = [
  { id: "new", label: "New", title: "New letters", sub: "Open a letter to look it over, then forward it to MENRO.", f: l => live(l) && !isForwarded(l) && l.status === "For Review" },
  { id: "fwd", label: "Forwarded to MENRO", title: "Forwarded to MENRO", sub: "Waiting for Sir JC's review.", f: l => live(l) && isForwarded(l) }
];
export const pages = TABS.map(t => ({ id: t.id, label: t.label, render: (sec, { letters }) => {
  const list = letters.filter(t.f);
  page(sec, t.title + " (" + list.length + ")", t.sub, `<div class="card">${lettersTable(list)}</div>`);
} }));
pages.push(schedulePage);