import { View, div, image } from "gpui-kit";
import { v_flex } from "gpui-base";
import { checking, layoutOptions, nextCommand, props, run, settings, window as appWindow } from "herdr";

// 16 full sunset frames, top to bottom. Each step shortens the invisible
// spacer by one frame. Herdr scrolls the sheet without a JS timer or file writes.
const count = 16;
const steps = Array.from({ length: count }, (_, i) => Array(count - i).fill("x").join("\n"));

export default class Sunset extends View {
  init(_, cx) {
    if (checking() || props()?.measure) return;
    cx.spawn(async cx => {
      for (;;) {
        const command = await nextCommand();
        if (command.startsWith("height:")) {
          this.height = Number(command.slice(7));
          cx.notify();
        }
      }
    });
  }

  render() {
    // The stack header spans the terminal. The existing right margin tracks
    // its height, including when a resize leaves the width unchanged.
    if (props()?.measure) return div().id("edge").size_full()
      .on_size_change(({ height }) => run("sunset.height:" + height));
    const layer = div().id("sunset").relative().size_full()
      .on_size_change(({ width }, cx) => { this.width = width; cx.notify(); });
    const speed = layoutOptions().waves;
    if (speed === "still" || !appWindow()?.visible || !this.width || !this.height) return layer;

    // Match cover fit. Round in window pixels before converting to layout units.
    const z = settings().zoom;
    const scale = Math.max(this.width / 814, this.height / 624);
    const w = Math.ceil(814 * scale), h = Math.ceil(624 * scale);
    const x = Math.floor((this.width - w) / 2), y = Math.floor((this.height - h) / 2);
    const sheetHeight = count * h;
    const spacer = div().id("step").flex_none().w(w / z).text_size(1)
      .text_color("#00000000").line_height(h / z).frames(steps, speed === "fast" ? 250 : 500);
    const sheet = image("mods/sunset/lake.png").id("lake").flex_none().w(w / z).h(sheetHeight / z);

    // Herdr 0.1.21 paints the zero-height header before the active tab,
    // clipping both to the stack. The tab keeps all its rows and handles input.
    return layer.child(v_flex().absolute().left(x / z).top((y - sheetHeight) / z).w(w / z)
      .child(spacer).child(sheet));
  }
}
