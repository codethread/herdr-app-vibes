import { originOf } from "./activity.js";
import { notify, terminals } from "herdr";
import { parseLink } from "./links.js";
import { openReview } from "./panel.js";

export function handleLink({ link, source }) {
  if (link.kind !== "url") return "pass";
  try {
    const target = parseLink(link.url);
    if (!target) return "pass";
    if (!source.cwd) throw Error("The terminal has no working directory.");
    openReview({ ...target, cwd: source.cwd, on: source.machine ?? null,
      origin: originOf(source.terminal, "Link source", terminals()) }, source);
  } catch (error) {
    notify({ title: "Cannot open Git Review", level: "error", body: String(error) });
  }
  return "handled";
}
