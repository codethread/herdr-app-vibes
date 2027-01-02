import { View, div } from "gpui-kit";
import { h_flex, v_flex, TextView } from "gpui-base";
import { checking, focused, nextCommand, props, run, shared, theme } from "herdr";

export default class Reader extends View {
  init(_, cx) {
    this.handle = cx.focus_handle();
    this.width = 550;
    if (!checking() && !props()?.native) cx.spawn(async () => {
      for (;;) {
        const key = await nextCommand();
        if (key === "focus" || key === "focus-" + props().terminal) this.handle.focus();
      }
    });
  }

  render() {
    const { terminal, native } = props() ?? {};
    const pane = (native ? "read-" : "p-") + terminal;
    const page = shared("folio.page." + terminal);
    const t = theme();
    const header = h_flex().w_full().h(38).items_center().gap(10).flex_none().px(16)
      .text_size(12).text_color(t.muted).bg("#242a31")
      .child(div().text_color(focused()?.pane === pane ? "#85e3c4" : t.muted).child(terminal ?? ""))
      .child(div().min_w(0).truncate().font_semibold().text_color(t.foreground).child(page?.name || "Untitled"));
    if (page?.changed) header.child(div().text_color("#f1c67b").child("Unsaved"));
    header.child(div().flex_1()).child(div().id("back").px(7).py(3).rounded(4)
      .cursor_pointer().hover(s => s.bg(t.hover).text_color(t.foreground))
      .on_click(() => run("folio.toggle-" + terminal)).child("Edit   ⌘⇧V"));
    const text = TextView.markdown("page-" + terminal + "-" + (page?.buffer ?? 0), page?.text || "*Empty buffer*")
      .raw_html(false).selectable(true).scrollable(true);
    return v_flex().id("page").size_full().bg("#191c22").track_focus(this.handle)
      .on_size_change((s, cx) => { this.width = s.width; cx.notify(); })
      .on_mouse_down("left", () => {
        if (focused()?.pane !== pane) {
          run("pane.focus", { pane });
          if (!native) run("reader.focus-" + terminal);
        } else this.handle.focus();
      })
      .child(header)
      .child(div().min_h(0).flex_1().w_full().overflow_hidden()
        .px(Math.max(18, (this.width - 676) / 2)).py(14).font_family("Geist")
        .text_color(t.foreground).text_size(17).line_height(1.55).child(text));
  }
}
