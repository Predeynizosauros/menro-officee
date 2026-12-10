// sides/tv.js - the office TV's own account: it only shows the TV Display, nothing else.
import { openTV } from "../extras/tv.js";
export const pages = [
  { id: "tv", label: "TV Display", static: true, render: (sec, ctx) => { openTV({ letters: ctx.letters, events: ctx.events, prs: ctx.prs, nests: ctx.nests, feedback: ctx.feedback, payrolls: ctx.payrolls }, { kiosk: true }); } }
];