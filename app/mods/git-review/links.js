// Paths are always repository-relative. A link cannot select a machine or a cwd.
export const modes = { all: "All changes", staged: "Staged", unstaged: "Unstaged", last: "Last commit" };

export function parseLink(url) {
  const match = /^https:\/\/review\.localhost(?:\/([^?#]*))?(?:\?([^#]*))?(?:#L(\d+))?$/.exec(url);
  if (!match) return null;
  const [, path = "", query = "", line] = match;
  const file = decodeURIComponent(path);
  if (file && (file.split("/").some(x => !x || x === "." || x === "..") || /[\x00-\x1f]/.test(file)))
    throw Error("Use a path relative to the repository root.");
  const params = new URLSearchParams(query);
  const mode = params.get("mode") || "all";
  const base = params.get("base"), head = params.get("head");
  if (!Object.hasOwn(modes, mode) || (head && !base) || (base && mode !== "all"))
    throw Error("Use all, staged, unstaged, last or a base with an optional head.");
  const side = params.get("side");
  if (side && side !== "before") throw Error("Use side=before for an old line.");
  if (line && (!Number.isSafeInteger(Number(line)) || !Number(line))) throw Error("Use a positive line number.");
  return { file, mode, base, head, side, line: Number(line) || null };
}

export function makeLink({ file, mode, base, head, line, side }) {
  const query = [];
  if (base) query.push("base=" + encodeURIComponent(base));
  if (head) query.push("head=" + encodeURIComponent(head));
  if (mode !== "all") query.push("mode=" + mode);
  if (side === "before") query.push("side=before");
  return "https://review.localhost/" + file.split("/").map(encodeURIComponent).join("/") +
    (query.length ? "?" + query.join("&") : "") + (line ? "#L" + line : "");
}
