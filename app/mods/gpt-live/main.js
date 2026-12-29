import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex, ScrollHandle } from "gpui-base";
import { agents, checking, exec, focused, home, layout, nextCommand, notify, panes, run, settings,
  terminals, theme, window } from "herdr";
import { chatter } from "./bridge.js";
import { activitySummary, costLabel, drawerShown, durationLabel, focusedAgent, VoiceSession } from "./session.js";
import { accents } from "./voices.js";

const visible = () => window()?.visible && drawerShown(layout());
const row = () => h_flex().w_full().flex_none().items_center();
const icon = name => svg("mods/gpt-live/" + name + ".svg").size(17).flex_none();
const level = value => Math.max(0, Math.min(1, Number(value) || 0));
const clock = ms => [Math.floor(ms / 60000), Math.floor(ms / 1000) % 60]
  .map(part => String(part).padStart(2, "0")).join(":");
const disclosure = "Voice can message or interrupt agents and share agent status and requested terminal text with OpenAI. " +
  "Only creating a new agent requires approval.";
const atBottom = scroll => scroll.offset().y + scroll.viewport_size().height >= scroll.content_size().height - 2;
const activityType = s => s.activity?.length ? "history" : s.tool_activity ? "summary" : "";

function outcome(status, ended, t) {
  const stopped = ended && (status === "running" || status === "waiting");
  const color = { running: t.ansi6, waiting: t.ansi3, done: t.ansi2, failed: t.ansi1, cancelled: t.muted }[status];
  const label = status[0].toUpperCase() + status.slice(1);
  return { color: stopped ? t.muted : color, label: stopped ? label + " at end" : label };
}

function activityRow(item, ended, t) {
  const { color, label } = outcome(item.status, ended, t);
  const name = item.kind === "delegation" ? "Delegation" : item.tool || "Tool";
  const detail = item.target ? name + " · " + item.target : name;
  return v_flex().id("work-" + item.id).w_full().flex_none().h(48).px(10).justify_center().gap(2)
    .border_t(1).border_color(t.border).tooltip(item.label + " · " + detail)
    .child(row().gap(8).text_size(12)
      .child(div().flex_1().min_w(0).truncate().font_medium().child(item.label))
      .child(div().flex_none().text_color(color).child(label)))
    .child(row().gap(8).text_size(11).text_color(t.muted)
      .child(div().flex_1().min_w(0).truncate().child(detail))
      .child(div().flex_none().child(durationLabel(item.duration_ms))));
}

function wave(t, large = false) {
  const unit = large ? 4 : 2;
  const bars = h_flex().items_center().justify_center().gap(unit);
  for (const [i, height] of [3, 6, 10, 5, 8, 4, 2].entries())
    bars.child(div().w(unit).h(height * unit).rounded(unit).bg(i < 3 ? t.ansi6 : t.ansi4));
  return bars;
}

function meter(name, value, color, t) {
  return row().gap(12).text_size(12).text_color(t.muted)
    .child(div().w(66).child(name))
    .child(div().flex_1().h(5).rounded(3).bg(t.input).overflow_hidden()
      .child(div().id(name).h_full().rounded(3).bg(color).w(level(value) * 100 + "%")));
}

function welcome(state, t, height) {
  const opening = ["closed", "opening"].includes(state.status);
  const error = state.status === "error";
  const title = error ? "Voice unavailable" : opening ? "Opening Chatter…" : "Ready to talk";
  const body = v_flex().flex_1().min_h(0).w_full().items_center().justify_center().gap(14).px(24)
    .text_center().overflow_hidden();
  if (height >= 610) body.child(h_flex().size(108).rounded_full().border_1().border_color(t.border)
    .justify_center().items_center().child(h_flex().size(88).rounded_full().bg(t.raised)
      .justify_center().items_center().child(wave(t, true))));
  body.child(div().font_semibold().text_size(19).child(title));
  if (height >= 460 || error || opening)
    body.child(div().w_full().text_size(13).line_height(1.45).text_color(error ? t.ansi1 : t.muted)
      .child(error ? state.error || "Check Chatter and try again." : opening ? "Checking for an existing call…"
        : "Speak naturally. You can interrupt a reply at any time."));
  return body;
}

export default class GPTLive extends View {
  init(_, cx) {
    this.voice = new VoiceSession(chatter(exec, home() + "/dev/chatter"), checking() ? null : localStorage,
      () => focusedAgent(focused(), agents()));
    this.scroll = ScrollHandle.new();
    this.height = 0;
    if (checking()) return;
    cx.spawn(async cx => {
      for (;;) this.command(await nextCommand(), cx);
    });
  }

  get compact() { return this.height < 460; }

  // A layout toggle can hide us without calling close() or render(). Check
  // visibility before polling. Hiding detaches this view from the native call.
  watch(cx) {
    if (checking() || this.timer || !visible()) return;
    this.timer = cx.timer.every(500, cx => {
      if (!visible()) return this.hide(cx);
      if (this.voice.id && !this.voice.pending) this.perform("poll", cx);
    });
    cx.timer.after(0, cx => {
      if (visible() && this.voice.state.status === "closed") this.perform("open", cx);
    });
  }

  hide(cx) {
    this.choosing = false;
    this.historyOpen = false;
    this.pressed = null;
    this.timer?.cancel();
    this.timer = null;
    cx.spawn(() => this.voice.hide());
  }

  async close() {
    await this.voice.hide();
  }

  command(name, cx) {
    if (!visible()) return;
    if (name === "close") {
      this.hide(cx);
      run("layout.hide", { id: "gpt-live" });
    } else if (name === "retry") this.perform("open", cx);
    else if (name === "talk") this.perform("start", cx);
    else if (["end", "mute", "pause", "resume"].includes(name)) this.perform(name, cx);
  }

  perform(action, cx, ...args) {
    cx.spawn(async cx => {
      if (["decide", "resume"].includes(action) && !visible()) return;
      const before = this.voice.state, review = this.voice.review;
      const task = action === "start" ? this.voice.start(visible) : this.voice[action](...args);
      if (!task) return;
      if (action === "start" || action === "resume") this.historyOpen = false;
      if (this.voice.id) this.choosing = false;
      if (action !== "poll") cx.notify();
      await task;
      if (!visible()) return this.hide(cx);
      this.voice.showSpawns({ terminals, panes, run, notify });
      if (this.voice.id) this.choosing = false;
      const scroll = this.scroll;
      const { transcript, status } = this.voice.state;
      const count = transcript.length;
      // The handle still describes the previous layout. Only follow if the
      // reader was at its end. A meter-only tick must not override a scroll.
      const changed = status !== before.status || review !== this.voice.review ||
        activityType(before) !== activityType(this.voice.state) ||
        count !== before.transcript.length ||
        transcript.some((turn, i) => turn.text !== before.transcript[i].text);
      if (count && (action === "start" || (changed && atBottom(scroll))))
        scroll.scroll_to_item(count);
      cx.notify();
    });
  }

  toggleHistory(cx) {
    const { activity, transcript } = this.voice.state;
    if (!activity?.length) return;
    this.historyOpen = !this.historyOpen;
    if (transcript.length && atBottom(this.scroll)) this.scroll.scroll_to_item(transcript.length);
    cx.notify();
  }

  activityLine(s, t) {
    const ended = ["ended", "paused", "pausing"].includes(s.status);
    const { item, activeCount } = activitySummary(s.activity, ended);
    const { color, label } = outcome(item.status, ended, t);
    const title = this.historyOpen ? "Recent activity · " + s.activity.length : item.label;
    const status = activeCount > 1 ? activeCount + " active" : label;
    return row().px(12).child(row().id("activity-toggle").h(31).rounded(7).px(9).gap(7)
      .bg(t.raised).text_size(12).cursor_pointer().hover(s => s.bg(t.hover))
      .tooltip(this.historyOpen ? "Collapse activity" : "Show recent activity · " + item.label)
      .on_click((_, cx) => this.toggleHistory(cx))
      .child(div().size(7).flex_none().rounded_full().bg(color))
      .child(div().flex_1().min_w(0).truncate().font_medium().child(title))
      .child(div().flex_none().text_color(color).child(status))
      .child(div().w(12).text_center().text_size(16).text_color(t.muted).child(this.historyOpen ? "−" : "+")));
  }

  history(s, t) {
    const list = v_flex().id("activity-history").w_full().flex_1().min_h(0).pr(4)
      .overflow_y_scrollbar().mode("hover").bg(t.surface).rounded(7);
    for (const item of s.activity) list.child(activityRow(item, s.status === "ended", t));
    // Share the space remaining above the fixed call and approval controls.
    return v_flex().w_full().flex_none().px(12).h("46%").max_h(Math.min(192, s.activity.length * 48))
      .child(list);
  }

  decision(review, approved, t) {
    const label = approved ? "Approve" : "Deny";
    const id = label + "-" + review.serial;
    const button = h_flex().id(id).h(34).flex_1().rounded(7).justify_center().items_center()
      .font_semibold().text_size(13).bg(approved ? t.ansi3 : t.hover)
      .text_color(approved ? t.background : t.foreground).child(label);
    if (this.voice.pending === "mute") return button.opacity(0.55);
    // Both ends of a single click must be on this exact request. A new
    // request arriving under the pointer cannot inherit a press.
    const press = e => { this.pressed = e.click_count === 1 ? id : null; };
    const click = (_, cx) => {
      const pressed = this.pressed;
      this.pressed = null;
      if (pressed === id && visible()) this.perform("decide", cx, review, approved);
    };
    return button.cursor_pointer().hover(s => s.opacity(0.8)).on_mouse_down("left", press).on_click(click);
  }

  reviewPanel(review, t) {
    // A max-height alone lets GPUI paint wrapped text past the measured
    // scroll range. Give the viewport a height and let its child grow.
    return v_flex().w_full().flex_none().gap(this.compact ? 6 : 9).px(16).py(this.compact ? 6 : 12).bg(t.raised)
      .border_t(1).border_color(t.border)
      .child(div().w_full().font_semibold().text_size(14).text_color(t.ansi3)
        .child("Start a new Codex agent?"))
      .child(v_flex().id("payload-" + review.serial).w_full().flex_none()
        .h(review.text.length < 65 ? 54 : this.compact ? 72 : 110)
        .overflow_y_scrollbar().mode("always").bg(t.surface).rounded(6).px(10)
        .child(v_flex().flex_none().w_full().py(8)
          .child(div().w_full().whitespace_normal().line_height(1.4).text_size(13).child(review.text))))
      .child(row().gap(9).child(this.decision(review, false, t)).child(this.decision(review, true, t)));
  }

  pick(action, id, cx) {
    if (!visible() || !this.voice.canChoose) return;
    if (action === "open") {
      this.choosing = true;
      cx.notify();
      return;
    }
    if (action === "done") this.choosing = false;
    cx.spawn(async cx => {
      const picker = this.voice.picker;
      const task = action === "preview" ? picker.preview(id)
        : action === "choose" ? picker.choose(id) : picker.stop();
      cx.notify();
      await task;
      cx.notify();
    });
  }

  previewButton(voice, t) {
    const playing = this.voice.picker.previewing === voice.id;
    return h_flex().id("sample-" + voice.id).size(28).flex_none().rounded_full()
      .items_center().justify_center().cursor_pointer()
      .bg(playing ? t.ansi6 : t.hover).text_color(playing ? t.background : t.foreground)
      .hover(s => s.bg(t.ansi6).text_color(t.background))
      .tooltip(playing ? "Stop " + voice.name : "Preview " + voice.name + " locally")
      .on_click((_, cx) => this.pick("preview", voice.id, cx))
      .child(icon(playing ? "end" : "play"));
  }

  voiceField(t) {
    const voice = this.voice.picker.selected;
    return row().h(42).pl(7).pr(10).gap(9).rounded(9).border_1().border_color(t.border).bg(t.surface)
      .child(this.previewButton(voice, t))
      .child(h_flex().id("voices").flex_1().h_full().min_w(0).gap(8).items_center()
        .cursor_pointer().tooltip("Choose an English voice").hover(s => s.text_color(t.ansi6))
        .on_click((_, cx) => this.pick("open", null, cx))
        .child(div().text_size(14).font_semibold().child(voice.name))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child(voice.accent))
        .child(icon("down")));
  }

  option(voice, t) {
    const selected = this.voice.picker.selected === voice;
    return h_flex().flex_1().min_w(0).h(41).items_center().pr(6).rounded(9).border_1()
      .border_color(selected ? t.ansi6 : t.border).bg(selected ? t.raised : t.surface)
      .child(h_flex().id("choose-" + voice.id).h_full().flex_1().min_w(0).items_center().gap(5).pl(7)
        .cursor_pointer().tooltip("Choose " + voice.name).hover(s => s.text_color(t.ansi6))
        .on_click((_, cx) => this.pick("choose", voice.id, cx))
        .child(div().w(12).flex_none().font_semibold().text_color(t.ansi6).child(selected ? "✓" : ""))
        .child(v_flex().flex_1().min_w(0).justify_center()
          .child(div().truncate().font_semibold().text_size(13).child(voice.name))
          .child(div().truncate().text_size(11).text_color(t.muted).child(voice.style))))
      .child(this.previewButton(voice, t));
  }

  voiceList(t) {
    const list = v_flex().id("english-voices").w_full().flex_1().min_h(0)
      .overflow_y_scrollbar().mode("hover").px(14).pb(14).gap(8);
    const group = ({ accent, voices }) => {
      const section = v_flex().flex_1().min_w(0).gap(4)
        .child(div().text_size(12).font_medium().text_color(t.muted).child(accent));
      for (let i = 0; i < voices.length; i += 2) {
        const pair = row().gap(7);
        for (const voice of voices.slice(i, i + 2)) pair.child(this.option(voice, t));
        section.child(pair);
      }
      return section;
    };
    for (let i = 0; i < accents.length; i++) {
      const line = row().gap(7).child(group(accents[i]));
      if (accents[i].voices.length === 1 && accents[i + 1]?.voices.length === 1)
        line.child(group(accents[++i]));
      list.child(line);
    }
    return v_flex().w_full().min_h(0).flex_1()
      .child(row().h(44).px(14)
        .child(div().flex_1().text_size(15).font_semibold().child("English voices"))
        .child(div().id("voices-done").rounded(6).px(8).py(5).cursor_pointer().font_medium()
          .text_color(t.ansi6).hover(s => s.bg(t.hover)).on_click((_, cx) => this.pick("done", null, cx))
          .child("Done")))
      .child(list);
  }

  button(name, label, glyph, primary, disabled = false) {
    const t = theme();
    const el = h_flex().id(name).h(40).flex_1().min_w(0).rounded(9).items_center().justify_center().gap(7)
      .text_size(14).font_semibold().bg(primary ? t.solid : t.hover)
      .text_color(primary ? t.solid_foreground : t.foreground);
    if (glyph) el.child(icon(glyph));
    el.child(label);
    if (disabled) return el.opacity(0.55);
    return el.cursor_pointer().hover(s => s.opacity(0.8)).on_click((_, cx) => this.command(name, cx));
  }

  conversation(s, t) {
    const cost = costLabel(s);
    const status = { live: s.muted ? "Muted" : "Live", ended: cost ? "Ended" : "Conversation ended",
      pausing: "Pausing…", paused: "Paused", connecting: "Connecting…", stopping: "Ending…" }[s.status];
    const list = v_flex().id("transcript").flex_1().min_h(0).w_full().overflow_y_scrollbar().mode("hover")
      .track_scroll(this.scroll).gap(18).px(18).pt(12);
    for (const turn of s.transcript) {
      const you = turn.role === "user";
      list.child(v_flex().flex_none().w_full().gap(4)
        .child(div().font_semibold().text_size(12).text_color(you ? t.ansi4 : t.ansi6).child(you ? "You" : "GPT-Live"))
        .child(div().w_full().whitespace_normal().line_height(1.45).text_size(14).child(turn.text)));
    }
    // Keep bottom spacing inside the scroll target. Padding after the target
    // would leave the handle short of the end and disable the next update.
    list.child(div().flex_none().h(13));
    if (!s.transcript.length) list.child(div().text_size(13).text_color(t.muted)
      .child(s.status === "connecting" ? "Allow Chatter Voice to use the microphone if prompted."
        : s.status === "live" ? "Your conversation will appear here." : "No transcript."));
    const body = v_flex().flex_1().min_h(0).w_full().overflow_hidden();
    if (!this.compact || s.status !== "ended" || cost)
      body.child(row().gap(8).px(18).py(this.compact ? 5 : 12).text_size(13)
        .child(div().size(8).rounded_full().bg(s.status === "live" ? (s.muted ? t.ansi3 : t.ansi2) : t.dim))
        .child(div().flex_1().font_semibold().child(status))
        .child(div().text_color(t.muted).child((cost ? cost + " · " : "") + clock(s.elapsed_ms))));
    const hasHistory = Boolean(s.activity?.length);
    if (hasHistory) body.child(this.activityLine(s, t));
    else if (this.voice.id && s.tool_activity && !(this.compact && this.voice.review))
      body.child(div().w_full().flex_none().px(18).pb(4).text_size(12).text_color(t.muted)
        .truncate().tooltip(s.tool_activity).child(s.tool_activity));
    const space = v_flex().flex_1().min_h(0).w_full().gap(7);
    if (hasHistory && this.historyOpen) space.child(this.history(s, t));
    return body.child(space.child(list));
  }

  render(cx) {
    this.watch(cx);
    const t = theme(), s = this.voice.state;
    const calling = Boolean(this.voice.id);
    const minimize = calling || s.status === "paused";
    const choosing = this.voice.canChoose && this.choosing;
    const footer = v_flex().w_full().flex_none().border_t(1).border_color(t.border)
      .p(this.compact ? 9 : 16).gap(this.compact ? 6 : 12);
    if (s.status === "paused") {
      if (s.error) footer.child(div().text_size(12).text_color(t.ansi1).child(s.error));
      footer.child(div().text_size(12).text_color(t.muted).child("Disconnected. Resume starts a paid call with recent context."))
        .child(row().gap(8).child(this.button("resume", "Resume", "play", true))
          .child(this.button("end", "End", "end", false)));
    } else if (s.status === "pausing") {
      footer.child(div().text_size(13).text_color(t.muted).child("Microphone off. Waiting for disconnect…"));
    } else if (calling) {
      if (!(this.compact && this.voice.review))
        footer.child(meter(s.muted ? "Muted" : "You", s.muted ? 0 : s.input_level, t.ansi4, t))
          .child(meter("GPT-Live", s.output_level, t.ansi6, t));
      const disabled = s.status !== "live" || ["mute", "approve"].includes(this.voice.pending);
      footer.child(row().gap(6)
          .child(this.button("mute", s.muted ? "Unmute" : "Mute", null, false, disabled))
          .child(this.button("pause", "Pause", null, false, disabled))
          .child(this.button("end", "End", "end", true, s.status === "stopping")));
    } else if (s.status === "error") {
      footer.child(row().child(this.button("retry", "Retry connection", null, true)));
    } else {
      const picker = this.voice.picker;
      if (this.voice.canChoose && !choosing) footer.child(this.voiceField(t));
      if (picker.error) footer.child(div().text_center().text_color(t.ansi1).text_size(12).child(picker.error));
      if (this.voice.canChoose) footer.child(div().w_full().text_size(12).line_height(1.35)
        .text_color(t.muted).child(disclosure));
      const label = choosing ? "Talk with " + picker.selected.name : "Talk";
      footer.child(row().child(this.button("talk", label, "mic", true, !this.voice.canChoose)))
        .child(div().w_full().text_center().text_size(12).text_color(t.muted)
          .child(choosing ? "Previews use no mic. Talk starts a paid call." : "Paid call continues until Pause or End, even if you quit Herdr."));
    }
    const focus = this.voice.focused;
    const badge = calling && focus
      ? div().max_w("48%").truncate().rounded(6).px(7).py(4).bg(t.raised).text_size(12).font_semibold()
        .text_color(t.ansi6).tooltip("Focused local agent · " + focus).child("Focus · " + focus)
      : div().text_color(t.muted).text_size(12)
        .child(this.compact && s.status === "ended" && !costLabel(s) ? "Ended" : "⌘⇧G");
    const panel = v_flex().id("drawer").size_full().overflow_hidden().bg(t.background).text_color(t.foreground)
      .on_size_change((size, cx) => {
        this.height = Math.floor(size.height / (settings().zoom || 1));
        cx.notify();
      })
      .child(row().h(this.compact ? 36 : 48).pl(18).pr(10).gap(10).border_b(1).border_color(t.border)
        .child(wave(t)).child(div().flex_1().font_semibold().text_size(15).child("GPT-Live"))
        .child(badge)
        .child(h_flex().id("dismiss").size(28).justify_center().items_center().rounded(6)
          .cursor_pointer().hover(s => s.bg(t.hover)).tooltip(!minimize ? "Close drawer"
            : ["paused", "pausing"].includes(s.status) ? "Minimize paused conversation"
              : "Minimize drawer · call and billing continue")
          .on_click((_, cx) => this.command("close", cx)).child(minimize ? div().w(13).h(2).rounded(1).bg(t.foreground) : icon("close"))))
      .child(choosing ? this.voiceList(t) : calling || ["paused", "ended"].includes(s.status) ? this.conversation(s, t) : welcome(s, t, this.height));
    if (this.voice.review) panel.child(this.reviewPanel(this.voice.review, t));
    return panel.child(footer);
  }
}
