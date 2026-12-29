import { View, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { checking, exec, home, layout, run, theme, window } from "herdr";

// Sample the Mac locally, even when a remote space has focus.
const sample = `
  let m = sys mem
  {cpu: (sys cpu --long | get cpu_usage | math avg),
   used: ($m.used | into int), total: ($m.total | into int)} | to json --raw
`;

const labels = {
  connecting: "Connecting…", live: "Live", muted: "Muted", review: "Approval needed",
  pausing: "Pausing…", paused: "Paused", stopping: "Ending…",
};

function tuckedAway(node) {
  if (node?.id === "gpt-live" && node.content?.mod === "gpt-live") return node.hidden === true;
  return node?.children?.some(tuckedAway) ?? false;
}

function voiceButton(status, rail, t) {
  const label = labels[status];
  const color = status === "live" ? t.ansi2 : status === "review" || status === "muted" ? t.ansi3 : t.ansi6;
  const mark = h_flex().items_center().justify_center().gap(2);
  const bars = status === "paused" ? [11, 11] : status === "muted" ? [3, 3, 3] : [5, 10, 15, 9, 5];
  for (const h of bars) mark.child(div().w(3).h(h).rounded(2).bg(color));
  const tip = status === "paused" ? "Voice disconnected" : "Call continues in Chatter";
  const button = h_flex().id("show-gpt-live").w_full().h(23).flex_none().items_center()
    .rounded(6).bg(t.raised).cursor_pointer().hover(el => el.bg(t.hover))
    .tooltip("GPT-Live · " + label + " · " + tip + " · Click to open")
    .on_click(() => run("layout.show", { id: "gpt-live" }));
  if (rail) return button.justify_center().child(mark);
  return button.px(8).gap(7).child(mark)
    .child(div().flex_1().min_w(0).truncate().font_medium().child("GPT-Live"))
    .child(div().text_color(color).text_size(11).font_semibold().child(label));
}

export default class MacStats extends View {
  init(_, cx) {
    if (checking()) return;
    this.refresh(cx);
    cx.timer.every(5000, cx => {
      this.refresh(cx);
      if (!this.voice) this.checkVoice(cx);
    });
    cx.timer.every(1500, cx => { if (this.voice) this.checkVoice(cx); });
  }

  // Read only the status of an existing helper. Never start Chatter, fetch
  // a transcript, or keep a copy of the session ID in sidebar storage.
  checkVoice(cx) {
    if (!this.tucked || this.checkingVoice || !window()?.visible) return;
    this.checkingVoice = true;
    cx.spawn(async cx => {
      let status;
      try {
        const result = await exec("/usr/bin/curl", ["--disable", "--silent", "--max-time", "1", "--noproxy", "*",
          "--unix-socket", home() + "/dev/chatter/.runtime/drawer.sock", "http://localhost/indicator"], { timeout: 1500 });
        if (result.code === 0) status = JSON.parse(result.stdout).status;
      } catch { /* Chatter is optional. */ }
      this.checkingVoice = false;
      const next = this.tucked && Object.hasOwn(labels, status) ? status : null;
      if (this.voice !== next) { this.voice = next; cx.notify(); }
    });
  }

  refresh(cx) {
    cx.spawn(async cx => {
      try {
        const result = await exec("nu", ["--no-config-file", "-c", sample], { timeout: 4000 });
        const data = JSON.parse(result.stdout);
        if (![data.cpu, data.used, data.total].every(Number.isFinite) || data.total <= 0)
          throw new Error("Invalid system sample");
        this.stats = data;
      } catch {
        this.stats = null;
      }
      cx.notify();
    });
  }

  render(cx) {
    const tucked = !checking() && tuckedAway(layout());
    if (this.tucked !== tucked) {
      this.tucked = tucked;
      this.voice = null;
      if (tucked) this.checkVoice(cx);
    }
    const t = theme();
    const s = this.stats;
    const width = layout()?.children?.find(c => c.id === "sidebar")?.size?.px ?? 268;
    const rail = width < 160;
    const meter = (label, value, percent, color) =>
      v_flex().w_full().gap(this.voice ? 2 : 5)
        .child(h_flex().w_full().items_center()
          .child(div().flex_1().text_color(t.muted).child(label))
          .when(!rail, el => el.child(div().font_medium().child(value))))
        .child(div().w_full().h(4).rounded(2).bg(t.input)
          .child(div().h_full().rounded(2).bg(color).w(Math.max(0, Math.min(percent, 100)) + "%")));

    const box = v_flex().size_full().justify_center().gap(this.voice ? 5 : 10).px(rail ? 9 : 16)
      .text_size(12).text_color(t.foreground).bg(t.chrome).border_t(1).border_color(t.border);
    if (this.voice) box.child(voiceButton(this.voice, rail, t));
    if (!s) return box.child(s === null ? (rail ? "N/A" : "Mac stats unavailable") : "…");
    const mem = s.used / s.total * 100;
    const amount = (s.used / 2 ** 30).toFixed(1) + " / " + (s.total / 2 ** 30) + " GiB";
    return box
      .child(meter("CPU", Math.round(s.cpu) + "%", s.cpu, t.ansi4))
      .child(meter(rail ? "RAM" : "Memory", width < 210 ? Math.round(mem) + "%" : amount, mem, t.ansi6));
  }
}
