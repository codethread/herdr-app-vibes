import { View, div, image, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { checking, closeOverlay, nextCommand, openOverlay, panes, props, run, shared, spaces, theme } from "herdr";
import { distance, track, wrap } from "./track.js";

const deckWidth = count => count === 2 ? 484 : 644;
const SLIDE = { duration: 250, easing: "ease-out" };
const HOLD = 660, FADE = 150;

function color(space, colors, t) {
  const token = colors[space.id];
  return /^#[0-9a-f]{6}$/i.test(token) ? token : t[token] ?? t.ansi6;
}

function card(space, { pos, left, width }, slot, ink, panes, t) {
  const active = pos === 0;
  const tab = space.tabs.find(tab => tab.active);
  const lead = panes.find(p => p.tab === tab?.id);
  const program = lead?.program;
  const title = program?.agent && lead.title !== lead.terminal ? lead.title : null;
  const label = tab?.named ? tab.name : lead?.name || title || program?.name || lead?.mod || tab?.name || "Terminal";
  const box = v_flex().id("card-" + slot).absolute().overflow_hidden()
    .left(left).w(width)
    .top(active ? 14 : 21).h(active ? 92 : 78).opacity(active ? 1 : 0.62)
    .rounded(12).border_1().border_color(active ? ink : t.border)
    .bg(active ? t.raised : t.surface).px(15).justify_center().gap(9);
  for (const prop of ["left", "top", "width", "height", "opacity"])
    box.transition(prop, SLIDE);
  const header = h_flex().w_full().items_center().gap(9)
    .child(div().size(11).rounded(3).flex_none().bg(ink))
    .child(div().flex_1().min_w(0).truncate().text_size(17).font_semibold().text_color(t.foreground).child(space.name));
  if (space.index <= 9 && width > 150)
    header.child(div().flex_none().text_size(12).text_color(t.muted).child("⌃" + space.index));
  const detail = h_flex().w_full().items_center().gap(7).text_size(12).text_color(t.muted);
  if (program?.icon) detail.child((program.tint ? svg(program.icon).text_color(t.muted) : image(program.icon))
    .size(14).flex_none());
  detail.child(div().min_w(0).flex_1().truncate().child(label));
  if (space.tabs.length > 1)
    detail.child(div().flex_none().child("+" + (space.tabs.length - 1)));
  return box.child(header).child(detail);
}

export default class SpaceCarousel extends View {
  init(_, cx) {
    this.preview = props()?.overlay;
    this.active = props()?.from;
    this.intent = props()?.direction;
    this.width = deckWidth(spaces().length);
    this.slot = 0;
    if (checking()) return;
    if (this.preview) this.linger(cx);
    // Both copies see key commands. Only the permanent bottom margin
    // switches spaces. The preview never focuses a pane or handles input.
    cx.spawn(async () => {
      for (;;) {
        const command = await nextCommand();
        if (command !== "next" && command !== "prev") continue;
        this.intent = command === "next" ? 1 : -1;
        if (!this.preview) run("space." + command);
      }
    });
  }

  show(from, step, count) {
    // Reuse the moving track on repeats. A named window also replaces a
    // still-fading copy if the controller was reloaded during the slide.
    const now = Date.now();
    if (!this.openUntil || now >= this.openUntil) {
      openOverlay({
        mod: "space-carousel", key: "space-carousel", kind: "window", frame: "none",
        width: deckWidth(count), height: 148, props: { from, direction: Math.sign(step) },
      });
    }
    this.openUntil = now + HOLD + FADE;
  }

  // Own the timers in the overlay so even a hot-reloaded copy goes away.
  linger(cx) {
    this.faded = false;
    this.fade?.cancel();
    this.dismiss?.cancel();
    this.fade = cx.timer.after(HOLD, cx => {
      this.faded = true;
      cx.notify();
      this.dismiss = cx.timer.after(FADE, () => closeOverlay(this.preview));
    });
  }

  render(cx) {
    const list = spaces();
    const old = list.findIndex(s => s.id === this.active);
    const current = list.findIndex(s => s.active);
    const t = theme();
    // Paint the starting positions once before giving GPUI its targets.
    // A continuous slot number keeps identities stable through wrap and reversal.
    const at = this.preview && !this.ready && old >= 0 ? old : current;
    if (at !== old && at >= 0 && old >= 0) {
      const step = distance(old, at, list.length, this.intent);
      this.intent = null;
      if (this.preview) {
        this.slot += step;
        this.linger(cx);
      } else {
        this.show(this.active, step, list.length);
      }
    }
    this.active = list[at]?.id;
    if (!this.preview) return div().size_full().bg(t.chrome);
    const frame = div().id("deck").relative().size_full().overflow_hidden().rounded(19)
      .bg(t.popover).border_1().border_color(t.border).opacity(this.faded ? 0 : 1)
      .transition("opacity", FADE)
      .on_size_change((size, cx) => {
        this.width = size.width;
        this.ready = true;
        cx.notify();
      });
    if (at < 0 || list.length < 2) return div();
    const colors = shared("space.colors") ?? {};
    const all = panes();
    for (const cell of track(this.width, list.length)) {
      const s = list[wrap(at + cell.pos, list.length)];
      frame.child(card(s, cell, this.slot + cell.pos, color(s, colors, t), all, t));
    }
    const dots = h_flex().absolute().left(0).right(0).bottom(16).gap(6).items_center().justify_center();
    for (const s of list) dots.child(div().id("dot-" + s.id).h(5).rounded(3)
      .w(s.id === this.active ? 18 : 5).transition("width", SLIDE)
      .bg(s.id === this.active ? color(s, colors, t) : t.dim));
    return frame.child(dots);
  }
}
