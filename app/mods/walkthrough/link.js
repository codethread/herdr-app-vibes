import { exec, notify } from "herdr";
import { destination } from "./model.js";

export async function handleLink({ link, source }) {
  const target = link.kind === "url" && destination(link.url);
  if (!target) return "pass";
  try {
    if (source.machine)
      throw Error("Walkthroughs are local to the Mac that captured them.");
    const args = [target.viewer, target.key];
    if (source.pane) args.push("--pane", source.pane);
    const result = await exec("hwalk", args);
    if (result.code !== 0) throw Error(result.stderr.trim() || result.stdout);
  } catch (error) {
    notify({
      title: "Cannot open walkthrough",
      body: String(error),
      level: "error",
    });
  }
  return "handled";
}
