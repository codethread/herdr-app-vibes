import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import {
  exec,
  focused,
  home,
  panes,
  placement,
  run,
  setShared,
  shared,
  terminals,
  theme,
  watchFolder,
} from "herdr";
import { liveSource, openRequest, openTarget, tabHistory } from "./model.js";

const pins = "walkthrough.pins";
export const railWidth = 32;
export const selected = (tab) => shared(pins)?.[tab];

export function pin(tab, key, all) {
  if (!tab) return;
  const next = { ...shared(pins) };
  const tabs = new Set(all.map((p) => p.tab));
  for (const id of Object.keys(next)) if (!tabs.has(id)) delete next[id];
  next[tab] = key;
  setShared(pins, next);
}

function open(tab, pane, key) {
  const all = panes();
  const target = openTarget(all, tab, pane, key);
  if (!target) return;
  pin(tab, key, all);
  // A request from an agent in another tab must not bring that tab forward.
  if (target.name === "pane.split" || focused()?.tab === tab)
    run(target.name, target.args);
}

export function receive(command, receiver) {
  const request = openRequest(command, panes(), focused()?.tab);
  if (request?.receiver === receiver)
    open(request.tab, request.pane, request.key);
}

export class Drawer {
  rows = [];

  async watch(cx) {
    const dir = home() + "/Library/Caches/herdr-walk";
    for (;;) {
      const change = watchFolder(dir).catch(() => null);
      try {
        const result = await exec("hwalk", ["list"]);
        if (result.code !== 0) throw Error(result.stderr);
        this.rows = JSON.parse(result.stdout);
        cx.notify();
      } catch (e) {
        console.log("Walkthrough history:", String(e));
      }
      const paths = await change;
      // The cache may not exist on first launch, or a watch may be reclaimed.
      await cx.sleep(paths?.length ? 80 : 3000);
    }
  }

  render() {
    const tab = focused()?.tab,
      all = panes();
    const key = selected(tab);
    const rows = tabHistory(this.rows, tab, all, terminals(), key);
    if (!rows.length) return div();
    const t = theme(),
      right = placement()?.edge === "right";
    const openKey = all.some((p) => p.tab === tab && p.mod === "walkthrough")
      ? key
      : null;
    const line = (rail, label) => {
      const edge = div()
        .w(railWidth)
        .flex_none()
        .flex()
        .items_center()
        .justify_center()
        .child(rail);
      return h_flex()
        .w_full()
        .items_center()
        .child(right ? label : edge)
        .child(right ? edge : label);
    };
    const header = line(
      svg("mods/walkthrough/book.svg").size(16).text_color(t.accent),
      h_flex()
        .flex_1()
        .px(12)
        .items_center()
        .gap(7)
        .child(div().font_semibold().text_size(13).child("Walkthroughs"))
        .child(
          div().text_size(11).text_color(t.muted).child(String(rows.length)),
        ),
    )
      .h(32)
      .tooltip("Walkthroughs in this tab");
    const list = v_flex()
      .id("history-" + tab)
      .w_full()
      .h(48 * Math.min(rows.length, 5))
      .overflow_y_scrollbar();
    rows.forEach((item) => {
      const active = openKey === item.key;
      const date = new Date(item.time);
      const time = [date.getHours(), date.getMinutes()]
        .map((n) => String(n).padStart(2, "0"))
        .join(":");
      const detail = [
        item.origin?.terminal,
        item.steps + (item.steps === 1 ? " step" : " steps"),
        time,
      ]
        .filter(Boolean)
        .join("  ·  ");
      list.child(
        line(
          div()
            .size(active ? 8 : 6)
            .rounded(5)
            .bg(active ? t.accent : t.input),
          v_flex()
            .min_w(0)
            .flex_1()
            .px(12)
            .gap(3)
            .child(
              div().truncate().font_medium().text_size(13).child(item.title),
            )
            .child(div().text_size(11).text_color(t.muted).child(detail)),
        )
          .id(item.key)
          .h(48)
          .flex_none()
          .cursor_pointer()
          .when(active, (el) => el.bg(t.selected))
          .hover((s) => s.bg(t.hover))
          .tooltip(item.title + "  ·  " + detail)
          .on_click(() => {
            if (focused()?.tab !== tab) return;
            const source = liveSource(item.origin, terminals());
            const origin =
              source &&
              panes().find(
                (p) => p.tab === tab && p.terminal === source.address,
              );
            open(tab, origin?.pane ?? focused()?.pane, item.key);
          }),
      );
    });
    return v_flex().w(304).text_color(t.foreground).child(header).child(list);
  }
}
