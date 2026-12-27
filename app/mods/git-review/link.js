import { originOf } from "./activity.js";
import { run, notify, terminals } from "herdr";
import { parseLink } from "./links.js";

export function handleLink({ link, source }) {
  if (link.kind !== "url") return "pass";
  try {
    const target = parseLink(link.url);
    if (!target) return "pass";
    if (!source.cwd) throw Error("The terminal has no working directory.");
    run("tab.new", {
      ...(source.space ? { space: source.space } : {}),
      name: "Git Review", mod: "git-review",
      props: { ...target, cwd: source.cwd, on: source.machine,
        origin: originOf(source.terminal, "Link source", terminals()) }
    });
  } catch (error) {
    notify({ title: "Cannot open Git Review", level: "error", body: String(error) });
  }
  return "handled";
}
