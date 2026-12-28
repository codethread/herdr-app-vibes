import { View, div } from "gpui-kit";
import { h_flex, v_flex, VirtualListScrollHandle, ScrollHandle, Scrollbar, Popover } from "gpui-base";
import { agents, checking, closeOverlay, exec, focused, nextCommand, notify, panes, props, run, settings,
  shared, setShared, spaces, terminals, theme, window, pickFolder } from "herdr";
import { activity, originOf, pointer } from "./activity.js";
import { activityMenu, fileActivity, markDot, markTip } from "./activity-view.js";
import { repository } from "./git.js";
import { openReview, showingReview, takeRequest } from "./panel.js";
import { remember } from "./panel-model.js";
import { parsePatch, reflow, nearestRow } from "./diff.js";
import { makeLink, modes } from "./links.js";
import { icon, glyph, row, space, label, separator, button, counts, pathLabel, fileLabel, comparison } from "./view.js";

const indexOf = (items, current, step) => (items.indexOf(current) + step + items.length) % items.length;
const preference = "git-review.stacked";
// Git's letter, the one shown, its theme color and its name. As in VS Code, U is untracked.
const statuses = {
  M: ["M", "ansi3", "Modified"], A: ["A", "ansi2", "Added"], D: ["D", "ansi1", "Deleted"],
  R: ["R", "ansi4", "Renamed"], T: ["T", "ansi3", "Type changed"], U: ["!", "ansi1", "Conflict"],
  "?": ["U", "ansi2", "Untracked"],
};

function currentSource() {
  const space = spaces().find(s => s.active), f = focused();
  const pane = f?.pane && panes().find(p => p.pane === f.pane);
  return { cwd: pane?.cwd || f?.cwd || space?.folder, on: space?.machine ?? null,
    origin: originOf(f?.terminal, "Opened from", terminals()) };
}

function toggleButton(t) {
  const on = showingReview();
  return h_flex().size_full().items_center().child(h_flex().id("panel-review")
    .h(28).px(9).gap(6).items_center().rounded(7).cursor_pointer()
    .accessibility_label("Git Review").tooltip("Git Review").text_size(12.5)
    .when(on, el => el.bg(t.selected)).text_color(on ? t.foreground : t.muted)
    .hover(s => s.bg(t.hover)).on_click(() => {
      if (on) run("layout.hide", { id: "panel" });
      else openReview();
    }).child(icon("git-compare", 14)).child("Review"));
}

export default class Review extends View {
  init(_, cx) {
    const p = props() || {};
    if (p.toggle) { this.toggle = true; return; }
    if (p.overlay && !checking()) {
      this.launch = true;
      const source = focused(), target = currentSource();
      cx.spawn(async cx => {
        await cx.sleep(1);
        closeOverlay(p.overlay);
        openReview(target, source);
      });
      return;
    }
    this.handle = cx.focus_handle();
    this.scroll = VirtualListScrollHandle.new();
    this.list = ScrollHandle.new();
    this.width = 750; this.height = 720;
    this.stacked = shared(preference);
    this.generation = 0;
    this.files = [];
    this.viewed = new Map();
    this.panel = p.panel;
    if (this.panel) this.saved = new Map();
    if (checking()) { this.target = { mode: "all" }; return; }
    if (!this.panel) {
      this.tab = focused()?.tab;
      this.load(p.cwd ? p : currentSource(), cx);
      this.handle.focus();
    }
    cx.spawn(async cx => {
      for (;;) if (await nextCommand() === "focus") {
        this.handle.focus();
        cx.notify();
      }
    });
    cx.timer.every(5000, cx => {
      if (this.git && window()?.visible && focused()?.tab === this.tab && !this.busy &&
          (!this.panel || showingReview())) this.refresh(cx, true);
    });
  }

  // The panel is one retained layout block. Remember navigation per tab,
  // but only keep the current patch and its Git commands in memory.
  syncPanel(cx) {
    const tab = focused()?.tab;
    if (!tab || !showingReview()) return;
    const request = takeRequest(tab);
    if (this.tab === tab && !request) return;
    if (this.tab && this.tab !== tab) {
      this.saved.set(this.tab, remember(this));
      const live = new Set(spaces().flatMap(s => s.tabs.map(t => t.id)));
      for (const id of this.saved.keys()) if (!live.has(id)) this.saved.delete(id);
    }
    this.tab = tab;
    this.load(request ?? this.saved.get(tab) ?? currentSource(), cx);
  }

  load(p, cx) {
    this.target = { mode: p.mode || "all", base: p.base, head: p.head };
    this.requested = p.file;
    this.line = p.line;
    this.side = p.side;
    this.link = p.link !== undefined ? p.link : p.file && p.origin ? p : null;
    this.context = p.context ?? 3;
    this.viewed = p.viewed ?? new Map();
    this.origin = p.origin;
    this.cwd = p.cwd;
    this.on = p.on;
    this.git = repository(exec, p.cwd, p.on);
    this.files = [];
    this.file = this.patch = this.raw = this.repo = this.data = null;
    this.menu = this.activityOpen = false;
    this.error = this.problem = this.notice = this.selected = null;
    this.hunk = 0;
    this.refresh(cx);
  }

  refresh(cx, auto = false) {
    const generation = ++this.generation;
    this.busy = true;
    cx.spawn(async cx => {
      try {
        const repo = await this.git.scan(this.target);
        if (this.generation !== generation) return;
        const { files } = repo;
        const previous = this.file?.path;
        const desired = this.requested || previous;
        const current = desired && files.find(f => f.path === desired || f.old === desired);
        this.notice = this.requested && !current ? "No change found for " + this.requested : null;
        if (current) this.requested = null;
        this.repo = repo; this.files = files;
        this.error = null;
        const file = this.requested ? null : current || files[0];
        if (file) {
          this.show(file, cx, auto && previous === file.path);
        } else {
          this.file = this.patch = null;
          this.busy = false;
        }
      } catch (err) {
        if (generation !== this.generation) return;
        this.error = String(err); this.busy = false;
        this.file = this.patch = this.repo = null; this.files = [];
      }
      cx.notify();
    });
  }

  show(file, cx, auto = false) {
    const generation = ++this.generation;
    const same = this.file?.path === file.path && Boolean(this.patch);
    this.file = file;
    if (this.requested && this.requested !== file.path && this.requested !== file.old) this.line = null;
    this.requested = this.notice = null;
    this.busy = true;
    if (!same) { this.patch = this.raw = this.problem = null; this.hunk = 0; this.selected = null; }
    if (!auto) this.list.scroll_to_item(this.files.indexOf(file));
    const repo = this.repo;
    cx.spawn(async cx => {
      try {
        const raw = await this.git.patch(repo, file, this.context);
        if (generation !== this.generation) return;
        if (!same || raw !== this.raw) {
          this.problem = null;
          this.selected = null;
          if (this.viewed.has(file.path) && this.viewed.get(file.path) !== fingerprint(raw)) this.viewed.delete(file.path);
          const patch = parsePatch(raw);
          this.patch = patch; this.raw = raw;
          if (!patch.rows.length) {
            this.problem = file.binary || /Binary files .* differ/.test(raw) ? "Binary file · no text diff"
              : file.old ? "Renamed without text changes" : file.fresh ? "Empty file"
              : file.from !== file.to ? "Mode changed from " + file.from + " to " + file.to
              : "No text changes";
          }
          this.reset = !same;
          this.layoutRows();
          if (this.line && patch.rows.length) {
            const index = nearestRow(patch.rows, this.line, this.side);
            this.select(index, true);
          }
          this.line = this.side = null;
        }
      } catch (err) {
        if (generation !== this.generation) return;
        this.problem = String(err); this.patch = this.raw = null;
      }
      this.busy = false;
      cx.notify();
    });
    cx.notify();
  }

  layoutRows() {
    const font = Math.max(11, Math.min(17, Math.round(Number(settings().font_size || 14) - 1)));
    this.wide = this.width >= 850;
    this.open = this.drawer ?? (this.wide || this.height > 620);
    this.vertical = this.stacked ?? (this.width < 810 && this.height > 480);
    this.rail = Math.min(292, Math.max(198, Math.round(this.width * 0.207)));
    this.railed = this.open && this.wide && this.files.length > 0;
    this.editorWidth = this.width - (this.railed ? this.rail : 0);
    this.single = this.file?.fresh || this.file?.status === "A" ? "b" : this.file?.status === "D" ? "a" : null;
    const digits = this.patch?.digits ?? 1;
    const gutter = Math.max(25, Math.ceil((font - 2) * 0.62 * digits) + 6);
    const width = this.single || this.vertical ? this.editorWidth : (this.editorWidth - 1) / 2;
    const columns = Math.max(1, Math.floor((width - gutter - 38) / (font * 0.62)));
    const height = Math.round(font * 1.45);
    this.ui = { font, height, gutter };
    if (!this.patch || (this.data?.source === this.patch && columns === this.data.columns)) return;
    const old = this.data?.rows[this.top()]?.index || 0;
    const selection = this.data?.starts[this.selected];
    const inView = selection >= this.top() && selection < this.top() + this.pageSize();
    this.data = { ...reflow(this.patch, this.file.path, columns), source: this.patch, columns };
    this.hunk = Math.max(0, Math.min(this.hunk, this.patch.hunks.length - 1));
    if (inView && !this.reset) this.scroll.scroll_to_item(this.data.starts[this.selected], "center");
    else this.scroll.scroll_to_item(this.reset ? 0 : this.data.starts[old] || 0);
    this.reset = false;
  }

  top() {
    return Math.floor(this.scroll.offset().y / this.ui.height);
  }

  pageSize() {
    return Math.max(1, Math.floor(this.scroll.viewport_size().height / this.ui.height));
  }

  orient(stacked) {
    this.stacked = stacked;
    setShared(preference, stacked);
    this.layoutRows();
  }

  // A terminal window takes focus as a layout block. Unlike a mod popup,
  // closing it doesn't always deliver nextCommand("focus").
  peek(terminal, cx) {
    const pane = focused()?.pane;
    run("terminal.peek", { terminal });
    cx.spawn(async cx => {
      await cx.sleep(30);
      if (focused()?.terminal === terminal && !focused().pane)
        await new Promise(resolve => { this.afterPeek = resolve; });
      await cx.sleep(1);
      if (pane && focused()?.pane === pane) { this.handle.focus(); cx.notify(); }
    });
  }

  goToFile(file, line, cx, side) {
    if (this.file?.path === file.path && this.patch?.rows.length) {
      this.select(line ? nearestRow(this.patch.rows, line, side) : this.patch.changes[0], true);
    } else {
      this.line = line; this.side = side;
      this.show(file, cx);
    }
  }

  navigate(step, cx) {
    if (this.files.length) this.show(this.files[indexOf(this.files, this.file, step)], cx);
  }

  jump(step) {
    if (!this.patch?.hunks.length) return;
    const points = this.patch.changes;
    this.select(points[(this.hunk + step + points.length) % points.length], true);
  }

  select(index, reveal = false) {
    const { hunks, changes, rows } = this.patch;
    this.hunk = Math.max(0, hunks.filter(start => start <= index).length - 1);
    this.selected = rows[index]?.header ? changes[this.hunk] : index;
    if (reveal) this.scroll.scroll_to_item(this.data.starts[this.selected], "center");
  }

  mark() {
    if (!this.file || this.raw == null) return;
    if (this.viewed.has(this.file.path)) this.viewed.delete(this.file.path);
    else this.viewed.set(this.file.path, fingerprint(this.raw));
  }

  changeMode(mode, cx) {
    this.target = { mode };
    this.menu = false; this.requested = null; this.line = null;
    this.handle.focus();
    this.viewed.clear();
    this.refresh(cx);
  }

  choose(cx) {
    cx.spawn(async cx => {
      const cwd = await pickFolder({ prompt: "Review Git repository" });
      if (cwd) this.load({ cwd, on: null }, cx);
    });
  }

  key(e, cx) {
    switch (e.keystroke) {
      case "escape": this.menu = this.activityOpen = false; break;
      case "r": this.refresh(cx); break;
      case "s": this.orient(!this.vertical); break;
      case "f": this.drawer = !this.open; break;
      case "v": this.mark(); break;
      case "left": this.navigate(-1, cx); break;
      case "right": this.navigate(1, cx); break;
      case "k": case "shift-f7": this.jump(-1); break;
      case "j": case "f7": this.jump(1); break;
      case "down": case "up": case "pagedown": case "pageup": {
        const page = this.pageSize(), step = e.key.startsWith("page") ? Math.max(1, page - 1) : 1;
        // GPUI reveals an item with the least movement. Target the far edge on the way down.
        const target = this.top() + (e.key.endsWith("up") ? -step : page - 1 + step);
        if (this.patch?.rows.length) this.scroll.scroll_to_item(Math.max(0, Math.min(this.data.rows.length - 1, target)));
        break;
      }
      default: return;
    }
    cx.stop_propagation(); cx.notify();
  }

  modeTitle() {
    return this.target.base ? "Compare" : modes[this.target.mode];
  }

  // What is under review: the file list, the comparison and a refresh.
  // These lead the rail when it is beside the editor, and otherwise the top bar.
  source(t, spread = false) {
    const menu = v_flex().w(172).p(4).gap(1).rounded(7).border(1).border_color(t.input)
      .bg(t.popover).text_color(t.foreground).text_size(12).shadow_lg()
      .children(Object.entries(modes).map(([mode, title]) => {
        const current = mode === this.target.mode && !this.target.base;
        return button(t, "mode-" + mode, title, cx => this.changeMode(mode, cx))
          .w_full().justify_start().text_color(t.foreground)
          .child(current ? icon("check", 13) : div().w(13).flex_none()).child(title);
      }));
    return [
      button(t, "drawer", "Toggle changed files  ·  F", () => this.drawer = !this.open, this.open && !this.wide)
        .child(icon("panel-left")),
      Popover.new("comparison").open(Boolean(this.menu))
        .on_open_change((open, cx) => { this.menu = open; if (!open) this.handle.focus(); cx.notify(); })
        .trigger(button(t, "modes", "Choose comparison", null, this.menu)
          .text_color(t.foreground).child(this.modeTitle()).child(icon("chevron-down", 12)))
        .content(menu),
      ...(spread ? [space()] : []),
      button(t, "reload", "Refresh  ·  R", cx => this.refresh(cx)).child(glyph("refresh", 14)),
    ];
  }

  layoutSwitch(t) {
    const choose = stacked => button(t, stacked ? "vertical" : "horizontal",
      (stacked ? "Top and bottom" : "Side by side") + "  ·  S", () => this.orient(stacked), stacked === this.vertical)
      .child(glyph(stacked ? "rows" : "columns"));
    return h_flex().flex_none().gap(2).child(choose(false)).child(choose(true));
  }

  explorer(t) {
    const width = this.wide ? this.rail : this.width;
    return v_flex().flex_none().bg(t.chrome).border_color(t.border)
      .when(this.wide, e => e.w(width).h_full().border_r(1)
        .child(row().h(34).px(6).gap(2).border_b(1).border_color(t.border).children(this.source(t, true))))
      .when(!this.wide, e => e.w_full().h(Math.min(this.height * 0.24, 150, 1 + this.files.length * 24)).border_b(1))
      .child(div().relative().flex_1().min_h(0)
        .child(v_flex().id("paths").absolute().inset_0().overflow_y_scroll().track_scroll(this.list)
          .children(this.files.map((file, i) => {
            const selected = file === this.file, reviewed = this.viewed.has(file.path);
            const [letter, color, status] = statuses[file.status] || [file.status, "ansi3", "Changed"];
            const slash = file.path.lastIndexOf("/");
            const detail = [slash > 0 && file.path.slice(0, slash), file.old && "← " + file.old].filter(Boolean).join("  ");
            const stat = counts(t, file.binary ? 0 : file.add, file.binary ? 0 : file.del);
            const marks = this.activity.marks.get(file);
            const tip = marks ? marks.map(markTip).join("\n") : reviewed ? "Viewed" : status;
            return row().id("path-" + i).items_start().min_h(24).pl(8).pr(12).py(4).gap(7).cursor_pointer().border_l(2)
              .border_color(selected ? t.ansi4 : "#00000000").when(selected, e => e.bg(t.selected))
              .hover(s => s.bg(t.hover)).tooltip(file.path + "  ·  " + tip)
              .on_click((_, cx) => this.show(file, cx))
              .child(h_flex().w(12).h(16).flex_none().items_center().justify_center()
                .child(reviewed ? icon("check", 12).text_color(t.muted) : label(letter, t[color], 11).font_semibold()))
              .child(fileLabel(t, file.path.slice(slash + 1), detail, width - 50 - stat.width - (marks ? 13 : 0),
                reviewed && !selected ? t.dim : t.foreground))
              .when(!!marks, e => e.child(div().pt(5).child(markDot(t, marks[0]))))
              .when(stat.width > 0, e => e.child(stat.element));
          })))
        .child(Scrollbar.vertical("paths").viewport_from_layout().absolute().inset_0()));
  }

  copyLink(cx) {
    const i = this.selected ?? this.patch?.changes[this.hunk];
    const change = this.patch?.rows[i];
    cx.write_to_clipboard(makeLink({ ...this.target, file: this.file.path, line: (change?.b || change?.a)?.number,
      side: change?.a && !change.b ? "before" : null }));
    notify({ title: "Review link copied", timeout: 1400 });
  }

  // On a desktop width this is the only bar above the diff. It also carries the
  // layout switch, and the source controls while the rail is closed.
  fileBar(t) {
    const w = this.editorWidth, lead = this.wide && !this.railed;
    const bar = () => row().min_h(34).px(6).py(4).gap(2).border_b(1).border_color(t.border).bg(t.background);
    const tools = e => e.children(this.source(t)).child(separator(t));
    if (!this.file) return bar().when(lead, tools).child(space()).child(this.layoutSwitch(t));

    const viewed = this.viewed.has(this.file.path), named = w >= 640;
    const n = this.patch?.hunks.length || 0;
    const position = this.open ? "" : (this.files.indexOf(this.file) + 1) + "/" + this.files.length;
    const change = w >= 760 ? "Change " + (this.hunk + 1) + " of " + n : (this.hunk + 1) + "/" + n;
    // Paths wrap by column, so add up what the controls leave for them.
    const used = 150 + (named ? 46 : 0) + (position ? position.length * 7 + 4 : 0)
      + (n ? 70 + change.length * 6.5 : 0) + (this.wide ? 67 : 0) + (lead ? 104 + this.modeTitle().length * 7 : 0);
    const inline = w - used >= 200;
    const { path, old } = this.file;
    const text = old ? old + " → " + path : path;
    const folder = text.length - path.length + path.lastIndexOf("/") + 1;
    const title = width => pathLabel(text, width, t.foreground, 12, folder, t.muted).flex_1();

    const nav = bar().when(lead, tools)
      .child(button(t, "prev", "Previous file  ·  ←", cx => this.navigate(-1, cx)).child(icon("chevron-left")))
      .when(!!position, e => e.child(label(position, t.muted, 11)))
      .child(button(t, "next", "Next file  ·  →", cx => this.navigate(1, cx)).child(icon("chevron-right")))
      .child(inline ? title(w - used).ml(4) : space())
      .when(n > 0, e => e
        .child(button(t, "back", "Previous change  ·  K", () => this.jump(-1)).child(glyph("arrow-up", 14)))
        .child(label(change, t.muted, 11))
        .child(button(t, "forward", "Next change  ·  J", () => this.jump(1)).child(glyph("arrow-down", 14)))
        .child(separator(t)))
      .child(button(t, "seen", "Toggle viewed  ·  V", () => this.mark())
        .child(viewed ? glyph("square-check", 14).text_color(t.ansi4) : icon("square", 14))
        .when(named, e => e.child("Viewed")))
      .child(button(t, "link", "Copy review link to this change", cx => this.copyLink(cx)).child(glyph("link", 14)))
      .when(this.wide, e => e.child(separator(t)).child(this.layoutSwitch(t)));
    if (inline) return nav;
    return v_flex().flex_none().w_full()
      .child(row().px(12).pt(6).pb(2).bg(t.background).child(title(w - 32)))
      .child(nav);
  }

  statusBar(t) {
    const w = this.width, repo = this.repo;
    const name = repo?.root.split("/").pop() || "Open repository…";
    const nameWidth = Math.min(w * 0.3, name.length * 7 + 4);
    const seen = this.files.filter(f => this.viewed.has(f.path)).length;
    const activity = w >= 320, hints = w - nameWidth > 1050;
    const progress = w - nameWidth >= 515 && this.files.length > 0, context = w - nameWidth >= 390 && !!this.file;
    const used = 90 + nameWidth + (activity ? (w >= 600 ? 169 : 105) : 0) + (hints ? 215 : 0) + (progress ? 105 : 0) + (context ? 105 : 0);
    const small = (...args) => button(t, ...args).min_h(18).text_size(11);
    return row().min_h(23).px(6).py(2).gap(4).bg(t.chrome).border_t(1).border_color(t.border)
      .child(small("folder", "Open a local repository", cx => this.choose(cx))
        .child(icon("folder", 12)).child(pathLabel(name, nameWidth, t.muted, 11)))
      .when(!!repo, e => e.child(icon("git-branch", 12).text_color(t.muted))
        .child(pathLabel(repo.branch, Math.max(40, w - used), t.muted, 11).flex_1()))
      .when(!repo, e => e.child(space()))
      .when(activity, e => e.child(activityMenu(this, t)).child(separator(t)))
      .when(hints, e => e.child(label("← → file    J K change    S layout", t.dim, 11)).child(separator(t)))
      .when(progress, e => e.child(label(seen + " of " + this.files.length + " viewed", t.muted, 11)))
      .when(context, e => e.child(small("context", "Show 3 or 20 lines around each change", cx => {
        this.context = this.context === 3 ? 20 : 3; this.show(this.file, cx);
      }).child(this.context + " context lines")));
  }

  render(cx) {
    if (this.toggle) return toggleButton(theme());
    if (this.launch) return div().p(10).child("Opening Git Review…");
    if (this.panel && !checking()) {
      this.syncPanel(cx);
      if (!this.target) return div();
    }
    if (this.afterPeek && focused()?.pane) {
      this.afterPeek();
      this.afterPeek = null;
    }
    this.layoutRows();
    const t = theme();
    this.activity = activity({ origin: this.origin, root: this.repo?.root, on: this.on, files: this.files },
      terminals(), agents(), panes());
    const message = this.error || this.notice || (this.file ? this.problem :
      this.busy ? "Reading changes…" : "No changes in this comparison");
    const editor = v_flex().flex_1().min_h(0).min_w(0).overflow_hidden()
      .when(this.wide || !!this.file, e => e.child(this.fileBar(t)));
    if (this.patch?.rows.length) {
      const ui = { ...this.ui, t, single: this.single, selected: this.selected, hunk: this.hunk,
        select: (key, cx) => { this.select(this.data.rows[Number(key)].index); cx.notify(); } };
      const point = pointer(this.activity, this.file, this.link, this.target);
      if (point) ui.activity = fileActivity(this, t, point);
      editor.child(comparison(ui, this.data, this.scroll, this.repo, this.patch, this.vertical, this.editorWidth));
    } else {
      editor.child(v_flex().flex_1().w_full().gap(12).items_center().justify_center()
        .child(icon("git-compare", 22).text_color(t.dim))
        .child(pathLabel(message || "Reading diff…", this.editorWidth - 60, t.muted))
        .when(!this.busy && !this.file, e => e.child(button(t, "browse", "Open another local repository", cx => this.choose(cx))
          .px(10).border(1).border_color(t.input).text_color(t.foreground).child("Open repository…"))));
    }
    return v_flex().id("root").size_full().bg(t.background).text_color(t.foreground).text_size(12)
      .overflow_hidden().track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx))
      .on_mouse_down("left", () => this.handle.focus())
      .on_size_change((size, cx) => {
        const zoom = settings().zoom || 1;
        this.width = Math.floor(size.width / zoom); this.height = Math.floor(size.height / zoom);
        this.layoutRows(); cx.notify();
      })
      .when(!this.wide, e => e.child(row().h(34).px(6).gap(2).border_b(1).border_color(t.border).bg(t.chrome)
        .children(this.source(t)).child(space()).child(this.layoutSwitch(t))))
      .child((this.wide ? h_flex().items_stretch() : v_flex()).flex_1().min_h(0).min_w(0)
        .when(this.open && this.files.length > 0, e => e.child(this.explorer(t))).child(editor))
      .child(this.statusBar(t));
  }
}

// The blob IDs in the index header stay the same when only context expands.
function fingerprint(raw) {
  return /^index (.+)$/m.exec(raw)?.[1] || raw;
}
