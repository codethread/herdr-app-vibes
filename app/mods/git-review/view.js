import { div, svg } from "gpui-kit";
import { v_flex, h_flex, Scrollbar, v_virtual_list } from "gpui-base";
import { wrap } from "./diff.js";

const image = path => size => svg("mods/" + path + ".svg").size(size).flex_none();
export const icon = (name, size = 15) => image("workspace-chrome/" + name)(size);
export const glyph = (name, size = 15) => image("git-review/" + name)(size);
export const space = () => div().flex_1();
export const row = () => h_flex().w_full().items_center().flex_none();
export const label = (text, color, size = 12) => div().flex_none().whitespace_nowrap().text_size(size).text_color(color).child(text);
export const separator = t => div().w(1).h(14).flex_none().mx(4).bg(t.border);

// Without an action the press belongs to the element around it, such as a Popover.
export function button(t, id, tip, action, selected = false) {
  return h_flex().id(id).min_h(24).px(6).gap(5).items_center().justify_center().flex_none().rounded(4)
    .text_color(selected ? t.foreground : t.muted).text_size(12).cursor_pointer().tooltip(tip)
    .when(selected, e => e.bg(t.selected))
    .hover(s => s.bg(t.hover).text_color(t.foreground))
    .when(!!action, e => e.on_click((_, cx) => { action(cx); cx.notify(); }));
}

const columnsIn = (width, size) => Math.max(2, Math.floor(width / (size * 0.63)));

// Break even a path with no whitespace. Use a fixed pitch for predictable widths.
// The first `lead` characters, usually the folder, can take a quieter color.
export function pathLabel(text, width, color, size = 12, lead = 0, leadColor = color) {
  let at = 0;
  return v_flex().min_w(0).font_family("Menlo").text_size(size).line_height(1.45).text_color(color)
    .children(wrap(text.replace(/[\r\n\t]/g, " "), columnsIn(width, size)).map(line => {
      const cut = Math.max(0, Math.min(line.length, lead - at));
      at += line.length;
      return h_flex().whitespace_nowrap()
        .when(cut > 0, e => e.child(div().flex_none().text_color(leadColor).child(line.slice(0, cut))))
        .when(cut < line.length, e => e.child(div().flex_none().child(line.slice(cut))));
    }));
}

// The folder follows the name when both fit, and otherwise wraps beneath it.
export function fileLabel(t, name, detail, width, color) {
  const inline = detail && wrap(name + "  " + detail, columnsIn(width, 11)).length === 1;
  return (inline ? h_flex().items_center().gap(7) : v_flex()).flex_1().min_w(0)
    .child(pathLabel(name, width, color, 11))
    .when(!!detail, e => e.child(pathLabel(detail, width, t.dim, 10)));
}

// A zero says nothing that the other number does not.
export function counts(t, add, del) {
  const parts = [];
  if (add) parts.push(["+" + add, t.ansi2]);
  if (del) parts.push(["−" + del, t.ansi1]);
  return {
    width: parts.reduce((sum, [text]) => sum + text.length * 6.4 + 5, 0),
    element: h_flex().h(16).gap(5).flex_none().items_center().font_family("Menlo")
      .children(parts.map(([text, color]) => label(text, color, 10))),
  };
}

function paneTitle(t, isAfter, name, amount, width, activity) {
  const named = width > 230;
  const room = width - (named ? 110 : 70);
  const control = activity?.header(Math.max(width >= 300 ? 50 : 0, room - name.length * 7));
  return h_flex().items_center().min_w(0).flex_1().min_h(23).bg(t.surface).px(10).py(3).gap(7)
    .border_b(1).border_color(t.border)
    .when(named, e => e.child(label(isAfter ? "After" : "Before", t.dim, 11)))
    .child(pathLabel(name, room - (control?.width || 0), t.muted, 11).flex_1())
    .when(!!control, e => e.child(control.element))
    .when(amount > 0, e => e.child(label((isAfter ? "+" : "−") + amount, isAfter ? t.ansi2 : t.ansi1, 11).font_family("Menlo")));
}

// Fixed columns are 21 px plus the numbers: 2 inset, 15 for the mark, 4 before the code.
const inset = 21;

function cell(line, after, ui, selected) {
  const { t, height, gutter, ink } = ui;
  const color = after ? t.ansi2 : t.ansi1;
  const content = h_flex().h(height).flex_1().min_w(0).overflow_hidden().items_center();
  if (!line) return content.bg(t.chrome).opacity(0.6);
  const changed = Boolean(line.mark), first = Boolean(line.number);
  const marked = first && ui.activity?.before === !after && ui.activity.tick === line.number;
  return content
    .when(changed, e => e.bg(color + "18"))
    .child(h_flex().h_full().w(gutter + inset - 4).mr(4).flex_none().items_center()
      .when(marked, e => e.border_l(2).border_color(ui.activity.color))
      .when(!marked, e => e.pl(2))
      .when(changed, e => e.bg(color + "20"))
      .child(div().w(gutter).flex_none().text_right().text_size(ui.font - 2)
        .text_color(selected ? t.foreground : changed ? color : t.dim).child(first ? String(line.number) : ""))
      .child(div().w(15).flex_none().text_center().text_color(color).child(first ? line.mark || "" : "")))
    .children(line.runs.map(run => div().flex_none().whitespace_nowrap().text_color(ink[run.kind])
      .when(run.strong, el => el.bg(color + "3b")).child(run.text)));
}

function physicalRow(r, side, ui) {
  const { t, height, gutter } = ui;
  const selected = ui.selected === r.index;
  if (r.header) {
    const line = side === "a" ? r.left : side === "b" || r.left === r.right ? r.right : r.left + " → " + r.right;
    return row().h(height).pl(gutter + inset).gap(10).bg(t.chrome)
      .child(label("Change " + r.header, r.header === ui.hunk + 1 ? t.ansi4 : t.muted, 11))
      .child(label("line " + line, t.dim, 11));
  }
  return row().h(height).when(selected, el => el.bg(t.ansi4 + "24"))
    .when(side !== "b", e => e.child(cell(r.a, false, ui, selected)))
    .when(!side, e => e.child(div().w(1).h_full().flex_none().bg(t.border)))
    .when(side !== "a", e => e.child(cell(r.b, true, ui, selected)));
}

export function comparison(ui, data, scroll, repo, patch, stacked, width) {
  const { t, font, height } = ui;
  // Green and red only ever mean added and removed, so no token uses them.
  ui.ink = { plain: t.foreground, comment: t.muted, number: t.ansi6, string: t.ansi3,
    keyword: t.ansi5, type: t.ansi6, property: t.ansi4, call: t.ansi4 };
  const title = after => paneTitle(t, after, after ? repo.after : repo.before, after ? patch.add : patch.del,
    stacked || ui.single ? width : width / 2, ui.activity?.before === !after ? ui.activity : null);
  function body(side) {
    const id = "diff-" + (side || "pair");
    return div().relative().flex_1().min_h(0).min_w(0).overflow_hidden().font_family("Menlo").text_size(font)
      .child(v_virtual_list(id, data.rows.length, height, i => String(i),
        range => data.rows.slice(range.start, range.end).map(r => physicalRow(r, side, ui)))
        .track_scroll(scroll).on_item_click(ui.select).size_full())
      .child(Scrollbar.vertical(id).viewport_from_layout().absolute().inset_0());
  }
  const area = v_flex().flex_1().min_h(0).min_w(0).overflow_hidden();
  if (ui.single) return area.child(row().child(title(ui.single === "b"))).child(body(ui.single));
  if (stacked) {
    const section = after => v_flex().flex_1().min_h(0)
      .child(row().child(title(after))).child(body(after ? "b" : "a"));
    return area.child(section(false)).child(div().h(1).flex_none().bg(t.input)).child(section(true));
  }
  return area.child(row().items_stretch().child(title(false)).child(div().w(1).flex_none().bg(t.border)).child(title(true)))
    .child(body(null));
}
