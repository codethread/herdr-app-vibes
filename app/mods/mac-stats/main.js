import { View, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { checking, exec, layout, theme } from "herdr";

// Sample the Mac locally, even when a remote space has focus.
const sample = `
  let m = sys mem
  {cpu: (sys cpu --long | get cpu_usage | math avg),
   used: ($m.used | into int), total: ($m.total | into int)} | to json --raw
`;

export default class MacStats extends View {
  init(_, cx) {
    if (checking()) return;
    this.refresh(cx);
    cx.timer.every(5000, cx => this.refresh(cx));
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

  render() {
    const t = theme();
    const s = this.stats;
    const width = layout()?.children?.find(c => c.id === "sidebar")?.size?.px ?? 268;
    const rail = width < 160;
    const meter = (label, value, percent, color) =>
      v_flex().w_full().gap(5)
        .child(h_flex().w_full().items_center()
          .child(div().flex_1().text_color(t.muted).child(label))
          .when(!rail, el => el.child(div().font_medium().child(value))))
        .child(div().w_full().h(4).rounded(2).bg(t.input)
          .child(div().h_full().rounded(2).bg(color).w(Math.max(0, Math.min(percent, 100)) + "%")));

    const box = v_flex().size_full().justify_center().gap(10).px(rail ? 9 : 16)
      .text_size(12).text_color(t.foreground).bg(t.chrome).border_t(1).border_color(t.border);
    if (!s) return box.child(s === null ? (rail ? "N/A" : "Mac stats unavailable") : "…");
    const mem = s.used / s.total * 100;
    const amount = (s.used / 2 ** 30).toFixed(1) + " / " + (s.total / 2 ** 30) + " GiB";
    return box
      .child(meter("CPU", Math.round(s.cpu) + "%", s.cpu, t.ansi4))
      .child(meter(rail ? "RAM" : "Memory", width < 210 ? Math.round(mem) + "%" : amount, mem, t.ansi6));
  }
}
