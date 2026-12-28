import { View, div, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { props, run, window as appWindow } from "herdr";

// Native frames() cycles text. Its measured height moves the sheet by one
// cell each tick without running a timer or re-entering JS on each frame.
function spacer(count, ms, width, step, reverse) {
  const states = Array.from({ length: count }, (_, i) =>
    Array(reverse ? count - i : i + 1).fill("x").join("\n"));
  return div().id("spacer").w(width).flex_none().text_size(1)
    .text_color("#00000000").line_height(step).frames(states, ms);
}

function toolbar(label, hz) {
  const hint = text => div().text_size(12).text_color("#b4bfdc").child(text);
  return h_flex().size_full().pl(84).pr(20).gap(16).bg("#0b1125f2")
    .child(div().text_size(15).font_semibold().text_color("#f1f4ff").child(label))
    .child(div().bg("#45344a").rounded(6).px(9).py(4).text_size(12)
      .text_color("#ffd6a4").child(hz ? hz + " fps" : "Paused"))
    .child(div().flex_1())
    .child(hint("↑ ↓  Scene"))
    .child(hint("← →  Rate"))
    .child(hint("Esc  Quit"));
}

export default class Ripple extends View {
  init() { this.index = -1; }

  render() {
    const { mode = "still", hz = 0, label } = props() || {};
    if (mode === "bar") return toolbar(label, hz);
    const count = 8 * hz, ms = hz ? 1000 / hz : 0;

    if (mode === "bg" || mode === "alpha") {
      // This clock is a sibling of the stack so selection keeps it alive.
      const slot = div().relative().size_full().overflow_hidden();
      if (!appWindow()?.visible) return slot;
      return slot.child(spacer(count, ms, 12, 2, false).absolute().top(0).left(0)
        .on_size_change(({ height }) => {
          const index = Math.round(height / 2) - 1;
          if (index < 0 || index >= count || this.index === index) return;
          this.index = index;
          run("layout.select", { stack: "scenes", child: "pic" + index });
        }));
    }

    // The lake starts at y=402 in the 814 × 624 wallpaper. Align the bottom
    // panel with the same center-cropped cover image on other screen sizes.
    const viewport = window.viewport_size();
    const scale = Math.max(viewport.width / 814, viewport.height / 624);
    const w = Math.round(814 * scale), h = Math.round(222 * scale);
    const x = Math.floor((viewport.width - w) / 2);
    const y = Math.floor(222 - viewport.height / 2 + 90 * scale);
    const panel = div().id("lake").relative().size_full().overflow_hidden()
      .on_size_change((_, cx) => cx.notify());
    const clip = div().absolute().left(x).top(y).w(w).h(h).overflow_hidden();
    if (mode === "sheet") {
      clip.child(v_flex().absolute().w(w).top(-count * h).left(0)
        .child(spacer(count, ms, w, h, true))
        .child(image("mods/ripple/s" + hz + ".png").id("strip")
          .flex_none().w(w).h(count * h)));
    } else {
      const path = mode === "gif" ? "g" + hz + ".gif" : "still.png";
      clip.child(image("mods/ripple/" + path).id("lake-" + path).w(w).h(h));
    }
    return panel.child(clip);
  }
}
