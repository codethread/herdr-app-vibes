import { div } from "gpui-kit";
import { h_flex, v_flex, Popover } from "gpui-base";
import { run } from "herdr";
import { button, glyph, icon, label, pathLabel, row, space } from "./view.js";

export const markDot = (t, item) => div().size(6).flex_none().rounded(3).bg(t[item.status] || t.ansi4);
export const markTip = p => p.program + " marked " + (p.line ? "line " + p.line : "this file") +
  (p.title ? " · " + p.title : "");
const shortName = item => item.program.length > 14 ? "Terminal" : item.program;

export function fileActivity(view, t, { person, extra, fromLink, line, side }) {
  const name = fromLink && view.origin.program !== person.program ? "terminal" : shortName(person);
  const before = view.single === "a" || side === "before";
  const tip = fromLink ? "Opened from " + person.address + (line ? " at line " + line : "") : markTip(person);
  const exact = line && view.patch.rows.some(r => (before ? r.a : r.b)?.number === line);
  return {
    before,
    tick: !fromLink && exact ? line : null,
    color: t[person.status] || t.ansi4,
    header(room) {
      const peek = button(t, "peek-here", "Peek at " + person.address + " without leaving the diff",
        cx => view.peek(person.address, cx)).min_h(18).text_size(11)
        .hover(s => s.bg(t.hover).text_color(t.ansi4)).child("Peek");
      const number = line ? (exact ? "L" : "near L") + line : "";
      const app = name === "Claude Code" ? "Claude" : name;
      const full = fromLink ? "From " + name : [app, person.status, number].filter(Boolean).join(" · ");
      const short = fromLink ? "From " + name : [person.status || "Marked", number].filter(Boolean).join(" · ");
      const caption = (room >= full.length * 6 + 80 ? full : short) + (extra ? " +" + extra : "");
      if (room < 50) return null;
      if (room < caption.length * 6 + 80) return { element: peek, width: 50 };
      const link = button(t, "marked-line", tip, cx => view.goToFile(view.file, line, cx, side))
        .min_h(18).text_size(11).child(fromLink ? glyph("link", 12) : markDot(t, person)).child(caption);
      return { element: h_flex().flex_none().items_center().child(link).child(peek), width: caption.length * 6 + 80 };
    },
  };
}

export function activityMenu(view, t) {
  const { people } = view.activity;
  const first = people[0];
  const blocked = people.filter(p => p.status === "blocked").length;
  const width = Math.min(372, Math.max(240, view.width - 30));
  const caption = blocked ? blocked + " blocked" : first && view.width >= 600 && people.length === 1
    ? [shortName(first), first.status].filter(Boolean).join(" · ") : "Agents" + (first ? " " + people.length : "");
  const close = () => { view.activityOpen = false; view.handle.focus(); };
  const items = people.map((item, i) => {
    const status = (item.status || "") + (Number.isFinite(item.progress) ? " " + item.progress + "%" : "");
    const act = (text, command) => button(t, command + i, text + " " + item.address, cx => {
      close();
      if (command === "terminal.peek") view.peek(item.address, cx);
      else run(command, { terminal: item.address });
    }).min_h(20).text_size(11).child(text);
    const path = item.path && item.path + (item.line ? ":" + item.line : "");
    return v_flex().flex_none().gap(3).px(10).py(7)
      .when(i > 0, el => el.border_t(1).border_color(t.border))
      .child(row().gap(5).child(item.status ? markDot(t, item) : icon("terminal", 12))
        .child(label(shortName(item), t.foreground).font_semibold())
        .when(!!status, el => el.child(label(status, t.muted, 11)))
        .child(space()).child(act("Peek", "terminal.peek"))
        .when(item.hasPane, el => el.child(act("Go to", "pane.focus"))))
      .child(pathLabel([item.kind, item.address, item.blocker].filter(Boolean).join(" · "), width - 38, t.dim, 10))
      .when(!!item.title, el => el.child(pathLabel(item.title, width - 38, t.foreground, 11)))
      .when(!!item.message, el => el.child(pathLabel(item.message, width - 38, t.muted, 11)))
      .when(!!item.file, el => el.child(button(t, "jump-" + i, "Go to the marked change", cx => {
        close(); view.goToFile(item.file, item.line, cx);
      }).justify_start().min_h(20).child(icon("file-text", 13))
        .child(pathLabel(path, width - 72, t.ansi4, 11))))
      .when(!!path && !item.file, el => el.child(pathLabel(path + " · not in this comparison", width - 38, t.muted, 11)));
  });
  const popup = v_flex().w(width).rounded(7).bg(t.popover).border(1).border_color(t.input).shadow_lg()
    .when(!items.length, e => e.child(div().px(10).py(12).text_color(t.muted).child("No live agents in this folder.")))
    .when(items.length > 0, e => e.child(v_flex().id("activity-list").max_h(Math.min(368, view.height * 0.65))
      .overflow_y_scrollbar().children(items)));
  return Popover.new("agents").anchor("bottom_right").open(!!view.activityOpen)
    .on_open_change((open, cx) => { view.activityOpen = open; if (!open) view.handle.focus(); cx.notify(); })
    .trigger(button(t, "activity", "See agents, tasks and live terminals", null, view.activityOpen)
      .min_h(18).text_size(11).child(first?.status ? markDot(t, first) : icon("terminal", 12))
      .child(caption).child(icon("chevron-down", 11))).content(popup);
}
