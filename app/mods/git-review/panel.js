import { focused, layout, run, setShared, shared } from "herdr";
import { reviewPanel } from "./panel-model.js";

const request = "git-review.request";
export const showingReview = () => reviewPanel(layout()) === "visible";

export function openReview(target, source = focused()) {
  // Keep the standalone viewer usable in layouts without our panel slot.
  if (!reviewPanel(layout())) {
    run("tab.new", { ...(source?.space ? { space: source.space } : {}),
      name: "Git Review", mod: "git-review", props: target });
    return;
  }
  // A hidden stack child may not have been created yet. Hand off the exact
  // link or palette target before revealing it. No patch content is shared.
  if (target) setShared(request, { tab: source?.tab, target });
  run("layout.select", { stack: "panel-body", child: "review" });
  run("layout.show", { id: "panel" });
}

export function takeRequest(tab) {
  const pending = shared(request);
  if (!pending || pending.tab !== tab) return null;
  setShared(request, null);
  return pending.target;
}
