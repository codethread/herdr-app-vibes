// Use Git's own comparison, including its handling of symlinks and binary files.
// Pass paths literally and resolve link-supplied revisions to commit IDs first.
const read = ["--no-optional-locks", "--literal-pathspecs", "-c", "core.fsmonitor=false",
  "-c", "diff.autoRefreshIndex=false"];
const flags = ["--no-color", "--no-ext-diff", "--no-textconv", "--find-renames", "--no-relative", "--diff-algorithm=histogram"];

export function repository(exec, cwd, on) {
  async function git(args, allow = []) {
    const result = await exec("git", [...read, ...args], { cwd, on });
    if (result.code !== 0 && !allow.includes(result.code))
      throw Error(result.stderr.trim() || "Git could not read this comparison.");
    return result.stdout.replace(/\n$/, "");
  }

  async function scan({ mode, base, head }) {
    cwd = await git(["rev-parse", "--show-toplevel"]);
    const branch = await git(["symbolic-ref", "--short", "-q", "HEAD"], [1]);
    const resolve = ref => git(["rev-parse", "--verify", "--end-of-options", ref + "^{commit}"]);
    const tip = await git(["rev-parse", "-q", "--verify", "HEAD"], [1]);
    const empty = () => git(["hash-object", "-t", "tree", "/dev/null"]);
    let range, before, after;
    if (base) {
      range = [await resolve(base)];
      if (head) range.push(await resolve(head));
      before = base; after = head || "Working tree";
    } else if (mode === "last") {
      if (!tip) throw Error("This repository has no commits yet.");
      const parent = await git(["rev-parse", "-q", "--verify", tip + "^"], [1]);
      range = [parent || await empty(), tip];
      before = parent ? parent.slice(0, 8) : "Empty tree"; after = tip.slice(0, 8);
    } else {
      range = mode === "unstaged" ? [] : [...(mode === "staged" ? ["--cached"] : []), tip || await empty()];
      before = mode === "unstaged" ? "Index" : tip ? "HEAD" : "Empty tree";
      after = mode === "staged" ? "Index" : "Working tree";
    }
    const diff = ["diff", ...flags, ...range];
    const files = parseStatus(await git([...diff, "--raw", "--numstat", "-z", "--"]));
    if (!head && (mode === "all" || mode === "unstaged")) {
      const others = await git(["ls-files", "-z", "--others", "--exclude-standard"]);
      for (const path of others.split("\0")) {
        if (path) files.push({ path, status: "?", fresh: true });
      }
    }
    return { root: cwd, branch: branch || tip.slice(0, 8), files, diff, before, after };
  }

  async function patch(repo, file, context) {
    const options = ["--unified=" + context, "--output-indicator-new=+", "--output-indicator-old=-", "--output-indicator-context= "];
    return file.fresh
      ? git(["diff", "--no-index", "--no-color", "--no-ext-diff", "--no-textconv", ...options,
        "--", "/dev/null", file.path], [1])
      : git([...repo.diff, ...options, "--", ...(file.old ? [file.old] : []), file.path]);
  }
  return { scan, patch };
}

// --raw -z gives status and both rename paths. --numstat -z follows in the same output.
function parseStatus(output) {
  const fields = output.split("\0"), files = new Map();
  let i = 0;
  while (fields[i]?.startsWith(":")) {
    const [, from, to, , , change] = fields[i++].split(/[: ]/);
    const status = change[0];
    const old = status === "R" ? fields[i++] : null;
    const path = fields[i++];
    const file = { path, old, status, from, to };
    if (files.get(path)?.status !== "U") files.set(path, file);
  }
  while (fields[i]) {
    const [added, removed, ...tail] = fields[i++].split("\t");
    let path = tail.join("\t");
    if (!path) { i++; path = fields[i++]; }
    const file = files.get(path);
    if (file) Object.assign(file, { add: Number(added) || 0, del: Number(removed) || 0, binary: added === "-" });
  }
  return [...files.values()];
}
