import { View, div } from "gpui-kit";
import { openOverlay } from "herdr";

export default class Underlay extends View {
  render() {
    return div().id("host").size_full().on_size_change(() => {
      if (this.opened) return;
      this.opened = true;
      openOverlay({
        kind: "window", frame: "none", width: 1, height: 1, at: { x: 0, y: 0 },
        layout: {
          type: "block", id: "foreground", background: "#00000000",
          content: { tab: "active" },
        },
      });
    });
  }
}
