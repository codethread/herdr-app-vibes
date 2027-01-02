import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import {
  checking, exec, focused, layout, nextCommand, notify, panes, props,
  run, setShared, setWindowTitle, theme,
} from "herdr";

function find(tree, id) {
  if (!tree) return;
  if (tree.id === id) return tree;
  for (const child of tree.children ?? []) {
    const match = find(child, id);
    if (match) return match;
  }
}

const modes = ["one", "two", "three"];
const titles = ["Fixed stack", "Per editor", "Native panes"];
const mint = "#85e3c4";

function mode() {
  const tree = layout();
  if (find(tree, "scene")?.active === "native") return "three";
  return find(tree, "editors")?.children[1]?.hidden ? "one" : "two";
}

function reading(t, which) {
  if (which === "three") return panes().some(p => p.pane === "read-" + t);
  return find(layout(), "slot-" + t)?.active === "page-" + t;
}

function button(id, title, active, action) {
  const t = theme();
  return h_flex().id(id).h(30).px(11).items_center().justify_center().rounded(7)
    .bg(active ? "#32443f" : "#22262e").text_color(active ? mint : t.muted)
    .text_size(13).font_medium().cursor_pointer().flex_none()
    .hover(s => s.bg("#363f4b").text_color(t.foreground))
    .on_click((_, cx) => action(cx)).child(title);
}

export default class Folio extends View {
  init(_, cx) {
    this.waiting = cx.focus_handle();
    this.config = props();
    this.editors = Object.keys(this.config?.editors ?? {});
    this.width = 1200;
    if (checking()) return;
    setWindowTitle("Markdown lab · Herdr Vibes");
    cx.spawn(async cx => {
      for (;;) this.command(await nextCommand(), cx);
    });
    cx.spawn(async cx => {
      for (let i = 0; i < 80 && !panes().length; i++) await cx.sleep(35);
      if (panes().length) this.focus(this.editors[0], mode());
    });
  }

  current() {
    const f = focused();
    return this.editors.find(t => f?.terminal === t || f?.pane === "read-" + t);
  }

  focus(t, which) {
    if (reading(t, which)) {
      // Composition readers borrow their hidden editor's identity.
      run("pane.focus", { pane: (which === "three" ? "read-" : "p-") + t });
      if (which !== "three") run("reader.focus-" + t);
    } else {
      run("pane.focus", { terminal: t });
    }
  }

  async capture(t) {
    const c = this.config;
    const result = await exec(c.nvim, ["--server", c.editors[t], "--remote-expr", "v:lua.folio()"], { timeout: 1800 });
    if (result.code) throw Error("Neovim " + t + " is no longer listening.");
    const page = JSON.parse(result.stdout);
    if (page.terminal !== t) throw Error("The editor belongs to another terminal.");
    // This shared state lives only in the demo's temporary app home.
    setShared("folio.page." + t, page);
  }

  async toggle(t, which, cx) {
    const show = !reading(t, which);
    if (show) await this.capture(t);
    if (which === "three") {
      const c = this.config;
      // Removing a focused reader would briefly focus the tab's first terminal.
      // Keep the source selected and hold input until the new tree arrives.
      if (!show) {
        run("pane.focus", { pane: "p-" + t });
        await cx.sleep(1);
      }
      this.waiting.focus();
      const result = await exec(c.python, [c.helper, t, show ? "show" : "hide"], { timeout: 2500 });
      if (result.code) throw Error(result.stderr.trim().split("\n").pop() || "Could not update the demo pane.");
      // The app applies Core's versioned document on its next refresh.
      for (let i = 0; i < 90 && reading(t, which) !== show; i++) await cx.sleep(25);
      if (reading(t, which) !== show) throw Error("Pane refresh timed out. Try again.");
    } else {
      run("layout.select", { stack: "slot-" + t, child: (show ? "page-" : "edit-") + t });
      for (let i = 0; i < 30 && reading(t, which) !== show; i++) await cx.sleep(5);
    }
    this.focus(t, which);
  }

  command(name, cx) {
    if (this.busy) return;
    const which = mode();
    if (name === "swap") {
      if (which !== "three" || this.editors.some(t => reading(t, which))) {
        notify({ title: "Switch to Native panes and return both editors to source first." });
        return;
      }
      run("pane.swap", { pane: "p-" + this.editors[0], target: "p-" + this.editors[1] });
      return;
    }
    const pick = modes.includes(name);
    const t = name.startsWith("toggle-") ? name.slice(7) :
      which === "one" ? this.editors[0] : this.current();
    if (!pick && name !== "toggle" && !name.startsWith("toggle-")) return;
    if (!pick && (!this.editors.includes(t) || (which === "one" && t !== this.editors[0]))) {
      notify({ title: "Click an editor or preview first." });
      return;
    }
    this.busy = true;
    cx.notify();
    cx.spawn(async cx => {
      try {
        if (pick) {
          for (const editor of this.editors.slice(0, name === "one" ? 1 : 2)) {
            if (reading(editor, name)) await this.capture(editor);
          }
          run("layout.select", { stack: "scene", child: name === "three" ? "native" : "desk" });
          if (name !== "three")
            run(name === "one" ? "layout.hide" : "layout.show", { id: "slot-" + this.editors[1] });
          await cx.sleep(10);
          this.focus(name === "one" ? this.editors[0] : t ?? this.editors[0], name);
        } else {
          await this.toggle(t, which, cx);
        }
      } catch (err) {
        if (!pick && which === "three") this.focus(t, which);
        notify({ title: "Markdown lab", body: String(err), level: "warning" });
      } finally {
        this.busy = false;
        cx.notify();
      }
    });
  }

  render() {
    const t = theme(), which = mode(), current = this.current();
    const row = h_flex().id("modes").track_focus(this.waiting).size_full().items_center().px(14).gap(6)
      .bg("#22262e").text_color(t.foreground)
      .on_size_change((s, cx) => { this.width = s.width; cx.notify(); });
    if (this.width > 1030)
      row.child(div().mr(14).text_size(14).font_semibold().child("Markdown lab"));
    modes.forEach((value, i) => row.child(button(value,
      "⌘" + (i + 1) + (this.width < 710 ? "" : "   " + titles[i]),
      which === value, cx => this.command(value, cx))));
    row.child(div().flex_1());
    if (which === "three" && this.width >= 890 && !this.editors.some(t => reading(t, which)))
      row.child(button("swap", "Swap   ⌘⇧S", false, cx => this.command("swap", cx)));
    this.editors.slice(0, which === "one" ? 1 : 2).forEach(terminal => {
      const text = (reading(terminal, which) ? "Edit" : "Preview") + "  " + terminal;
      row.child(button("toggle-" + terminal, text, current === terminal,
        cx => this.command("toggle-" + terminal, cx)));
    });
    if (this.width > 620)
      row.child(div().ml(8).text_size(13).text_color(t.muted).child(this.busy ? "…" : "⌘⇧V"));
    return row;
  }
}
