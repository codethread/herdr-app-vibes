import { View, div } from "gpui-kit";
import { h_flex, v_flex, Editor, EditorState, ScrollHandle, TextView } from "gpui-base";
import { checking, home, nextCommand, notify, panes, props, readTextFile, run,
  settings, terminals, theme } from "herdr";
import { liveSource, sourceRange, reference, snippet, snippetRange } from "./model.js";

const row = () => h_flex().w_full().items_center().flex_none();
const range = s => s.path + ":" + s.start + (s.end === s.start ? "" : "–" + s.end);
const language = { mjs: "js", jsx: "js", ts: "js", tsx: "js", jsonc: "json", toml: "yaml" };
const fontSize = 13;

function sourceEditor(step, value) {
  const t = theme(), ext = step.path.split(".").pop().toLowerCase();
  return EditorState.new({ value, language: language[ext] || ext, font_size: fontSize,
    readonly: true, soft_wrap: true, line_numbers: true, folding: false,
    syntax: { keyword: t.ansi5, string: t.ansi2, comment: t.dim,
      function: t.ansi4, type: t.ansi3, number: t.ansi1, constant: t.ansi6 } });
}

function button(id, label, tip, action) {
  const t = theme();
  return div().id(id).flex_none().px(6).py(4).rounded(4).cursor_pointer()
    .text_size(12).text_color(t.muted).hover(s => s.bg(t.hover).text_color(t.foreground))
    .tooltip(tip).on_click((_, cx) => { action(cx); cx.notify(); }).child(label);
}

export default class Walkthrough extends View {
  init(_, cx) {
    this.handle = cx.focus_handle();
    this.scroll = ScrollHandle.new();
    this.width = 550;
    this.index = 0;
    this.key = props()?.walk;
    if (checking() || !/^[a-f0-9]{16}$/.test(this.key)) {
      this.message = "Run hwalk demo in a terminal and Cmd-click a walkthrough link.";
      return;
    }
    // A split only accepts keyboard focus once the root has a layout.
    this.firstLayout = true;
    cx.spawn(async cx => {
      for (;;) if (await nextCommand() === "focus") { this.handle.focus(); cx.notify(); }
    });
    cx.spawn(async cx => {
      try {
        const raw = await readTextFile(home() + "/Library/Caches/herdr-walk/" + this.key + "/walk.json");
        const data = raw && JSON.parse(raw);
        if (data?.version !== 1 || !data.steps?.length) throw Error("Missing capture");
        this.snippets = data.steps.map(snippet);
        this.walk = data;
      } catch {
        this.message = "This walkthrough is unavailable. Ask the agent for a fresh link.";
      }
      cx.notify();
    });
  }

  select(i) {
    this.current?.release();
    this.current = null;
    this.index = Math.max(0, Math.min(i, this.walk.steps.length - 1));
    this.scroll.scroll_to_item(Math.floor(this.index / this.columns));
    this.handle.focus();
  }

  context(i, cx) {
    this.select(i);
    const step = this.walk.steps[i];
    cx.spawn(async cx => {
      try {
        const file = await readTextFile(this.walk.root + "/" + step.path);
        if (this.index !== i || this.current) return;
        const match = file != null && sourceRange(file, step);
        if (!match) throw Error("The lines changed or the file moved. Showing the captured code.");
        this.current = sourceEditor(step, match.value);
        this.current.set_selected_range(match.selection);
      } catch (err) {
        notify({ title: "Cannot show current file", body: err.message || String(err), level: "warning" });
      }
      cx.notify();
    });
  }

  followUp(i, cx) {
    const source = liveSource(this.walk.origin, terminals());
    const block = this.snippets[i];
    cx.write_to_clipboard(reference(this.walk, i, block.pressed ?? block.selection));
    block.pressed = null;
    notify({ title: "Step copied", body: source?.status ? "Paste it with your question." : "", timeout: 1800 });
    if (source?.status) run(panes().some(p => p.terminal === source.address) ? "pane.focus" : "terminal.peek",
      { terminal: source.address });
  }

  dismiss() {
    const pane = panes().find(p => p.focused && p.mod === "walkthrough");
    if (pane) run("pane.close", { pane: pane.pane });
  }

  keyDown(e, cx) {
    if (!this.walk) return;
    switch (e.keystroke) {
      case "j": case "right": this.select(this.index + 1); break;
      case "k": case "left": this.select(this.index - 1); break;
      case "s": this.pair = this.columns === 1; this.select(this.index); break;
      case "enter": this.context(this.index, cx); break;
      case "q": this.dismiss(); break;
      case "escape": this.select(this.index); break;
      default: return;
    }
    cx.stop_propagation(); cx.notify();
  }

  get columns() {
    return this.walk.steps.length > 1 && (this.pair ?? this.width >= 980) ? 2 : 1;
  }

  step(t, i, source) {
    const step = this.walk.steps[i], active = i === this.index;
    const paired = this.columns === 2 && (i % 2 === 1 || i + 1 < this.walk.steps.length);
    const width = paired ? this.width / 2 : this.width;
    const block = this.snippets[i];
    const code = TextView.markdown("snippet" + i, block.markdown)
      .w_full().min_w(0).raw_html(false).selectable(true).scrollable(false)
      .on_selection_change((selection, cx) => {
        block.selection = snippetRange(block, selection?.range);
        if (selection && this.index !== i) { this.index = i; cx.notify(); }
      });
    for (const { start, end, color } of block.highlights)
      code.highlight_range(start, end, t[color] + "20");
    const pick = (_, cx) => { this.index = i; this.handle.focus(); cx.notify(); };
    const header = row().gap(7)
      .child(div().flex_none().text_color(active ? t.ansi4 : t.muted).font_semibold()
        .child(String(i + 1).padStart(2, "0")))
      .child(div().flex_1().min_w(0).font_family("Menlo").text_size(12).text_color(t.muted)
        .on_click(pick).child(range(step)));
    const tools = h_flex().flex_none().gap(3)
      .child(button("context" + i, "Source", "View this range in the current file  ·  Enter", cx => this.context(i, cx)))
      .child(button("copy" + i, source?.status ? "Follow up" : "Copy ref", source?.status ?
        "Copy step or selection and return to " + source.address : "Copy step or selection for a follow-up", cx => this.followUp(i, cx))
        // Pressing a button may clear the native selection before the click fires.
        .on_mouse_down("left", () => { block.pressed = block.selection; }));
    const narrow = width < 390;
    if (!narrow) header.child(tools);
    return v_flex().id("step" + i).min_w(0).flex_1().gap(7).px(14).py(12)
      .border_b(1).border_color(t.border)
      .child(header)
      .when(narrow, el => el.child(tools))
      .child(div().w_full().line_height(1.45).text_size(14).on_click(pick).child(step.why))
      .child(div().id("code" + i).w_full().min_w(0).flex_none()
        .border_l(2).border_color(active ? t.ansi4 : t.input)
        .on_mouse_down("left", (_, cx) => { this.index = i; cx.notify(); })
        .child(code));
  }

  render() {
    const t = theme();
    const view = v_flex().id("walkthrough").size_full().overflow_hidden().bg(t.background)
      .text_color(t.foreground).text_size(13).track_focus(this.handle)
      .on_key_down((e, cx) => this.keyDown(e, cx))
      .on_size_change((size, cx) => {
        if (this.firstLayout && panes().some(p => p.focused && p.mod === "walkthrough")) this.handle.focus();
        this.firstLayout = false;
        this.width = Math.floor(size.width / (settings().zoom || 1)); cx.notify();
      });
    if (!this.walk) return view.p(16).child(this.message || "Loading walkthrough…");
    const { title, root, steps, origin } = this.walk;
    const source = liveSource(origin, terminals());
    const n = steps.length, cols = this.columns;
    view.child(row().px(12).py(7).gap(4).border_b(1).border_color(t.border)
      .child(div().flex_1().min_w(0).font_semibold().text_size(15).child(title))
      .when(n > 1, el => el
        .child(button("prev", "←", "Previous step  ·  K", () => this.select(this.index - 1)))
        .child(div().text_color(t.muted).text_size(12).child((this.index + 1) + " / " + n))
        .child(button("next", "→", "Next step  ·  J", () => this.select(this.index + 1))))
      .child(button("dismiss", "×", "Close only the walkthrough pane  ·  Q", () => this.dismiss()).text_size(16)));
    if (this.current) {
      view.child(row().gap(8).px(8).py(5).bg(t.chrome)
        .child(button("back", "← Back", "Back to the walkthrough  ·  Esc", () => this.select(this.index)))
        .child(div().flex_1().min_w(0).text_color(t.muted).child(range(steps[this.index]))))
        .child(div().px(14).py(9).w_full().line_height(1.45).border_b(1).border_color(t.border)
          .child(steps[this.index].why))
        .child(Editor.new(this.current).flex_1().min_h(0).text_size(fontSize));
    } else {
      const body = v_flex().id("steps").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll);
      for (let i = 0; i < n; i += cols) {
        body.child(row().items_stretch().child(this.step(t, i, source))
          .when(cols === 2 && i + 1 < n, el => el.child(this.step(t, i + 1, source))));
      }
      view.child(body);
    }
    return view.child(row().bg(t.chrome).gap(6).px(10).py(3).border_t(1).border_color(t.border)
      .child(div().text_size(11).text_color(t.muted).flex_1().min_w(0).truncate()
        .child(root.split("/").pop() + "  ·  Snapshot" + (source ?
          "  ·  " + [source.address, source.status].filter(Boolean).join("  ") : origin ? "  ·  Terminal closed" : "")))
      .when(n > 1 && !this.current, el => el
        .when(this.width > 430, e => e.child(div().text_size(11).text_color(t.dim).child("J / K   Step")))
        .child(button("layout", cols === 1 ? "Side by side" : "Stack", "Switch layout  ·  S",
          () => { this.pair = cols === 1; this.select(this.index); }))));
  }
}
