import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { scenes, ink, mono, icon } from "./shapes.js";

export const white = "#f6f6f2", muted = "#b5b6bf", line = "#393a40";
export const center = () => h_flex().items_center();
export const label = (text, size=14) => div().text_size(size).whitespace_nowrap().child(text);
export const glyph = (name, size=16) => svg("mods/workspace-chrome/"+name+".svg").size(size).flex_none();
export const button = (id, press) => center().id(id).cursor_pointer().justify_center().rounded(8)
  .on_mouse_down("left", (_, cx) => cx.stop_propagation())
  .on_click((_, cx) => press(cx)).hover(s => s.bg(line));

function snippet(scene, preset, compact) {
  const lines = scene.code(preset);
  return v_flex().rounded(10).bg("#141518").p(compact ? 10 : 17).gap(4)
    .children(lines.map((l,i) => mono(l || " ", compact ? 12 : 13).line_height(1.32)
      .text_color(l.startsWith("//") ? muted : (i===0 || l.startsWith(".")) ? scene.color : white)));
}

function options(scene, p, command) {
  return h_flex().h(36).w_full().p(3).bg("#151619").gap(2).rounded(9)
    .children(scene.options.map((o, i) => button("preset-" + i, () => command("preset"+i))
      .flex_1().h_full().text_color(p === i ? ink : muted)
      .when(p === i, b => b.bg(scene.color).hover(s => s.bg(scene.color)))
      .child(label(o, 13).font_semibold())));
}

export function inspector(state, command, wide, floating, roomy) {
  const id = state.active, scene = scenes[id], p = state.presets[id];
  const title = center().gap(9).h(28)
    .child(icon(scene.mark, 24).text_color(scene.color))
    .child(label(scene.title, 19).font_semibold()).child(div().flex_1())
    .child(button("detach", () => command(floating ? "dock" : "detach")).size(28)
      .tooltip(floating ? "Dock inspector" : "Float inspector")
      .child(floating ? glyph("panel-right") : icon("detach", 16)))
    .child(button("hide", () => command("inspector")).size(28).tooltip("Hide inspector  I").child(glyph("x")));
  const body = v_flex().w_full().justify_between().gap(wide ? 10 : 18)
    .child(title)
    .child(div().w_full().min_w(0).text_size(14).line_height(1.4).text_color(muted).child(scene.note))
    .child(options(scene, p, command));
  const act = button("action", () => command("play")).h(38).w_full().gap(10)
    .bg(scene.color).text_color(ink).hover(s => s.opacity(.84).bg(scene.color))
    .child(label(state.paused[id] ? "Restart" : scene.action, 14).font_semibold())
    .child(mono("SPACE", 11).opacity(.65));
  const pane = (wide ? h_flex() : v_flex()).size_full().p(wide ? 16 : 20)
    .gap(wide ? 18 : 20).rounded(16).bg("#232428").border(1).border_color(line)
    .text_color(white).overflow_hidden();
  if (wide) return pane.child(body.flex_1().min_w(0).h_full()).child(v_flex().w(242).flex_none().h_full().justify_between().gap(8)
    .child(snippet(scene, p, true)).child(act));
  return pane.child(body).child(snippet(scene, p, false)).child(act)
    .when(roomy, b => b.child(v_flex().border_t(1).border_color(line).pt(18).gap(10)
      .child(mono("PANEL MOTION   /   M", 11).text_color(muted))
      .child(div().w_full().text_size(14).line_height(1.4).text_color(white).child([
        "Slide eases each panel into place over 300 ms.",
        "Spring carries each panel just past its target before settling.",
        "Snap applies the new positions immediately.",
      ][state.motion]))
      .child(button("change-motion", () => command("motion")).bg(line).h(34)
        .child(label("Try " + ["Spring", "Snap", "Slide"][state.motion], 13)))))
    .when(!floating, b => b.child(div().flex_1())
      .child(mono("GPUI KIT   /   HERDR", 11).text_color(muted)));
}
