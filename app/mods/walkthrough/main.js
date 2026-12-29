import { View, div } from "gpui-kit";
import {
  h_flex,
  v_flex,
  Editor,
  EditorState,
  ScrollHandle,
  Textarea,
  TextareaState,
} from "gpui-base";
import {
  checking,
  focused,
  home,
  nextCommand,
  notify,
  panes,
  props,
  readTextFile,
  run,
  settings,
  terminals,
  theme,
} from "herdr";
import { liveSource, sourceRange, reference } from "./model.js";
import { Drawer, pin, railWidth, receive, selected } from "./drawer.js";

const row = () => h_flex().w_full().items_center().flex_none();
const range = (s) =>
  s.path + ":" + s.start + (s.end === s.start ? "" : "–" + s.end);
const language = {
  mjs: "js",
  jsx: "js",
  ts: "js",
  tsx: "js",
  jsonc: "json",
  toml: "yaml",
};
const fontSize = 13;
const snippetFont = "Menlo",
  lineHeight = 1.6;

function editor(step, value, full = false) {
  const t = theme(),
    ext = step.path.split(".").pop().toLowerCase();
  return EditorState.new({
    value,
    language: language[ext] || ext,
    font_size: fontSize,
    font_family: full ? undefined : snippetFont,
    readonly: true,
    soft_wrap: true,
    line_numbers: full,
    folding: false,
    syntax: {
      keyword: t.ansi5,
      string: t.ansi2,
      comment: t.dim,
      function: t.ansi4,
      type: t.ansi3,
      number: t.ansi1,
      constant: t.ansi6,
    },
  });
}

// Herdr 0.1.21 uses the same wrap engine for both controls. Only Textarea
// can grow to fit, so let it size the box without painting or taking input.
function snippet(step) {
  const measure = TextareaState.new({ value: step.code });
  measure.set_auto_grow(step.end - step.start + 1, step.code.length + 1);
  return { measure, code: editor(step, step.code) };
}

function snippetView({ measure, code }, i) {
  // Even without line numbers, Editor reserves a 6 px gutter before app zoom.
  const gutter = 6 / (settings().zoom || 1);
  // The editor adds half a viewport (at least three rows) after the code.
  // Fit that space inside the editor, clipping it outside the measured box.
  // With no vertical overflow, wheel events reach the enclosing step list.
  return div()
    .id("snippet" + i)
    .relative()
    .w_full()
    .flex_none()
    .overflow_hidden()
    .on_size_change((_, cx) => cx.notify()) // Reflow once native wrapping settles.
    .child(
      Textarea.new(measure)
        .invisible()
        .w_full()
        .pr(gutter)
        .font_family(snippetFont)
        .text_size(fontSize)
        .line_height(lineHeight),
    )
    .child(
      Editor.new(code)
        .absolute()
        .top(0)
        .left(0)
        .w_full()
        .h("200%")
        .min_h(Math.ceil(6 * fontSize * lineHeight))
        .text_size(fontSize)
        .line_height(lineHeight),
    );
}

function button(id, label, tip, action) {
  const t = theme();
  return div()
    .id(id)
    .flex_none()
    .px(6)
    .py(4)
    .rounded(4)
    .cursor_pointer()
    .text_size(12)
    .text_color(t.muted)
    .hover((s) => s.bg(t.hover).text_color(t.foreground))
    .tooltip(tip)
    .on_click((_, cx) => {
      action(cx);
      cx.notify();
    })
    .child(label);
}

export default class Walkthrough extends View {
  init(_, cx) {
    const config = props();
    if (config?.drawer) this.drawer = new Drawer();
    if (!checking())
      cx.spawn(async (cx) => {
        for (;;) {
          const command = await nextCommand();
          if (command === "focus") this.handle?.focus();
          else receive(command, this.drawer ? "drawer" : "viewer");
          cx.notify();
        }
      });
    if (this.drawer) {
      if (!checking()) cx.spawn((cx) => this.drawer.watch(cx));
      return;
    }
    this.handle = cx.focus_handle();
    this.scroll = ScrollHandle.new();
    this.width = 550;
    this.index = 0;
    this.tab = config?.tab ?? focused()?.tab;
    if (checking() || !/^[a-f0-9]{16}$/.test(config?.walk)) {
      this.message =
        "Run hwalk demo in a terminal and Cmd-click a walkthrough link.";
      return;
    }
    // Adopt a pane created before the drawer, or restored from the tab model.
    const key = selected(this.tab) ?? config.walk;
    pin(this.tab, key, panes());
    // A split only accepts keyboard focus once the root has a layout.
    this.firstLayout = true;
    this.load(key, cx);
  }

  load(key, cx) {
    if (!/^[a-f0-9]{16}$/.test(key)) return;
    this.key = key;
    const request = (this.request = {});
    cx.spawn(async (cx) => {
      try {
        const raw = await readTextFile(
          home() + "/Library/Caches/herdr-walk/" + key + "/walk.json",
        );
        if (this.request !== request) return;
        const data = raw && JSON.parse(raw);
        if (data?.version !== 1 || !data.steps?.length)
          throw Error("Missing capture");
        const snippets = data.steps.map((step, i) => {
          const block = snippet(step);
          block.code.on("focus", (_, cx) => {
            if (this.walk !== data) return;
            this.index = i;
            cx.notify();
          });
          return block;
        });
        this.current?.release();
        this.current = null;
        for (const block of this.snippets ?? []) {
          block.code.release();
          block.measure.release();
        }
        this.snippets = snippets;
        this.index = 0;
        this.scroll.scroll_to_item(0);
        this.message = null;
        this.walk = data;
        this.loadedKey = key;
      } catch {
        if (this.request !== request) return;
        const message =
          "This walkthrough is unavailable. Ask the agent for a fresh link.";
        if (this.walk) {
          this.key = this.loadedKey;
          pin(this.tab, this.key, panes());
          notify({ title: message, level: "warning" });
        } else this.message = message;
      }
      cx.notify();
    });
  }

  select(i) {
    this.current?.release();
    this.current = null;
    this.index = Math.max(0, Math.min(i, this.walk.steps.length - 1));
    this.scroll.scroll_to_item(this.index);
    this.handle.focus();
  }

  context(i, cx) {
    this.select(i);
    const walk = this.walk,
      step = walk.steps[i];
    cx.spawn(async (cx) => {
      try {
        const file = await readTextFile(walk.root + "/" + step.path);
        if (this.walk !== walk || this.index !== i || this.current) return;
        const match = file != null && sourceRange(file, step);
        if (!match)
          throw Error(
            "The lines changed or the file moved. Showing the captured code.",
          );
        this.current = editor(step, match.value, true);
        this.current.set_selected_range(match.selection);
      } catch (err) {
        if (this.walk !== walk) return;
        notify({
          title: "Cannot show current file",
          body: err.message || String(err),
          level: "warning",
        });
      }
      cx.notify();
    });
  }

  followUp(i, cx) {
    const source = liveSource(this.walk.origin, terminals());
    cx.write_to_clipboard(
      reference(this.walk, i, this.snippets[i].code.selected_range()),
    );
    notify({
      title: "Step copied",
      body: source?.status ? "Paste it with your question." : "",
      timeout: 1800,
    });
    if (source?.status)
      run(
        panes().some((p) => p.terminal === source.address)
          ? "pane.focus"
          : "terminal.peek",
        { terminal: source.address },
      );
  }

  dismiss() {
    const pane = panes().find((p) => p.focused && p.mod === "walkthrough");
    if (pane) run("pane.close", { pane: pane.pane });
  }

  keyDown(e, cx) {
    if (!this.walk) return;
    switch (e.keystroke) {
      case "j":
      case "right":
        this.select(this.index + 1);
        break;
      case "k":
      case "left":
        this.select(this.index - 1);
        break;
      case "enter":
        this.context(this.index, cx);
        break;
      case "q":
        this.dismiss();
        break;
      case "escape":
        this.select(this.index);
        break;
      default:
        return;
    }
    cx.stop_propagation();
    cx.notify();
  }

  step(t, i, source) {
    const step = this.walk.steps[i],
      active = i === this.index;
    const pick = (_, cx) => {
      this.index = i;
      this.handle.focus();
      cx.notify();
    };
    const header = row()
      .gap(7)
      .child(
        div()
          .flex_none()
          .text_color(active ? t.ansi4 : t.muted)
          .font_semibold()
          .child(String(i + 1).padStart(2, "0")),
      )
      .child(
        div()
          .flex_1()
          .min_w(0)
          .font_family("Menlo")
          .text_size(12)
          .text_color(t.muted)
          .on_click(pick)
          .child(range(step)),
      );
    const tools = h_flex()
      .flex_none()
      .gap(3)
      .child(
        button(
          "context" + i,
          "Source",
          "View this range in the current file  ·  Enter",
          (cx) => this.context(i, cx),
        ),
      )
      .child(
        button(
          "copy" + i,
          source?.status ? "Follow up" : "Copy ref",
          source?.status
            ? "Copy step or selection and return to " + source.address
            : "Copy step or selection for a follow-up",
          (cx) => this.followUp(i, cx),
        ),
      );
    const narrow = this.width - railWidth < 390;
    if (!narrow) header.child(tools);
    return v_flex()
      .id("step" + i)
      .w_full()
      .flex_none()
      .gap(7)
      .pl(14)
      .pr(14 + railWidth) // Keep code and Follow up clear of the closed drawer.
      .py(12)
      .border_b(1)
      .border_color(t.border)
      .child(header)
      .when(narrow, (el) => el.child(tools))
      .child(
        div()
          .w_full()
          .line_height(1.45)
          .text_size(14)
          .on_click(pick)
          .child(step.why),
      )
      .child(
        div()
          .w_full()
          .flex_none()
          .py(6)
          .px(8)
          .rounded(5)
          .bg(t.surface)
          .border_l(2)
          .border_color(active ? t.ansi4 : t.input)
          .overflow_hidden()
          .child(snippetView(this.snippets[i], i)),
      );
  }

  render(cx) {
    if (this.drawer) return this.drawer.render();
    const key = this.tab && selected(this.tab);
    if (key && this.key && key !== this.key) this.load(key, cx);
    const t = theme();
    const view = v_flex()
      .id("walkthrough")
      .size_full()
      .overflow_hidden()
      .bg(t.background)
      .text_color(t.foreground)
      .text_size(13)
      .track_focus(this.handle)
      .on_key_down((e, cx) => this.keyDown(e, cx))
      .on_size_change((size, cx) => {
        if (
          this.firstLayout &&
          panes().some((p) => p.focused && p.mod === "walkthrough")
        )
          this.handle.focus();
        this.firstLayout = false;
        this.width = Math.floor(size.width / (settings().zoom || 1));
        cx.notify();
      });
    if (!this.walk)
      return view.p(16).child(this.message || "Loading walkthrough…");
    const { title, root, steps, origin } = this.walk;
    const source = liveSource(origin, terminals());
    const n = steps.length;
    view.child(
      row()
        .px(12)
        .py(7)
        .gap(4)
        .border_b(1)
        .border_color(t.border)
        .child(
          div().flex_1().min_w(0).font_semibold().text_size(15).child(title),
        )
        .when(n > 1, (el) =>
          el
            .child(
              button("prev", "←", "Previous step  ·  K", () =>
                this.select(this.index - 1),
              ),
            )
            .child(
              div()
                .text_color(t.muted)
                .text_size(12)
                .child(this.index + 1 + " / " + n),
            )
            .child(
              button("next", "→", "Next step  ·  J", () =>
                this.select(this.index + 1),
              ),
            ),
        )
        .child(
          button("dismiss", "×", "Close only the walkthrough pane  ·  Q", () =>
            this.dismiss(),
          ).text_size(16),
        ),
    );
    if (this.current) {
      view
        .child(
          row()
            .gap(8)
            .px(8)
            .py(5)
            .bg(t.chrome)
            .child(
              button("back", "← Back", "Back to the walkthrough  ·  Esc", () =>
                this.select(this.index),
              ),
            )
            .child(
              div()
                .flex_1()
                .min_w(0)
                .text_color(t.muted)
                .child(range(steps[this.index])),
            ),
        )
        .child(
          div()
            .px(14)
            .py(9)
            .w_full()
            .line_height(1.45)
            .border_b(1)
            .border_color(t.border)
            .child(steps[this.index].why),
        )
        .child(Editor.new(this.current).flex_1().min_h(0).text_size(fontSize));
    } else {
      const body = v_flex()
        .id("steps")
        .flex_1()
        .min_h(0)
        .overflow_y_scrollbar()
        .track_scroll(this.scroll);
      for (let i = 0; i < n; i++) body.child(this.step(t, i, source));
      view.child(body);
    }
    return view.child(
      row()
        .bg(t.chrome)
        .gap(6)
        .px(10)
        .py(3)
        .border_t(1)
        .border_color(t.border)
        .child(
          div()
            .text_size(11)
            .text_color(t.muted)
            .flex_1()
            .min_w(0)
            .truncate()
            .child(
              root.split("/").pop() +
                "  ·  Snapshot" +
                (source
                  ? "  ·  " +
                    [source.address, source.status].filter(Boolean).join("  ")
                  : origin
                    ? "  ·  Terminal closed"
                    : ""),
            ),
        )
        .when(n > 1 && !this.current && this.width > 430, (el) =>
          el.child(div().text_size(11).text_color(t.dim).child("J / K   Step")),
        ),
    );
  }
}
