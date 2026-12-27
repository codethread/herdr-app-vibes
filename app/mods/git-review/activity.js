// A clicked link identifies a terminal, not the author of the diff. Only an
// explicit mark in this folder associates live activity with a particular file.
export function originOf(terminal, kind, list) {
  const entry = terminal && list.find(t => t.address === terminal);
  if (!entry) return null;
  return { terminal, kind, created: entry.created_ms, program: entry.program?.name };
}

export function activity({ origin, root, on, files }, terminals, agents, panes) {
  const byAddress = new Map(agents.map(a => [a.address, a]));
  const byPane = new Map(panes.filter(p => p.terminal).map(p => [p.terminal, p]));
  const live = terminals.filter(t => t.state === "live");
  const source = t => t.address === origin?.terminal &&
    (origin.created == null || origin.created === t.created_ms);
  const inFolder = new Set(), direct = new Set();
  const reporting = t => byAddress.has(t.address) || t.status || t.labels?.["review.file"] || t.labels?.["review.task"];
  for (const t of live) {
    const machine = t.address.includes("/") ? t.address.split("/")[0] : null;
    const cwd = byPane.get(t.address)?.cwd || t.foreground?.cwd || t.cwd;
    if (root && machine === (on ?? null) &&
        (cwd === root || cwd?.startsWith(root.endsWith("/") ? root : root + "/"))) {
      inFolder.add(t.address);
      if (reporting(t)) direct.add(t.address);
    }
    if (source(t)) direct.add(t.address);
  }

  const people = [];
  for (const t of live) {
    const helper = t.parent && direct.has(t.parent);
    if (!direct.has(t.address) && !(helper && reporting(t))) continue;
    const agent = byAddress.get(t.address);
    const report = t.report || {};
    const program = agent?.program?.name || t.program?.name || report.app || "Terminal";
    const title = t.labels?.["review.task"] || report.msg || report.title || agent?.title || t.title || t.name;
    const path = inFolder.has(t.address) ? t.labels?.["review.file"] : null;
    const file = path && files.find(f => f.path === path || f.old === path);
    const line = Number(t.labels?.["review.line"]);
    people.push({
      address: t.address, status: agent?.status || t.status, program, progress: report.progress,
      title: title && title !== t.address && title !== program ? title : null,
      message: report.msg !== title ? report.msg : null,
      blocker: report.state === "blocked" ? report.kind : null,
      kind: source(t) ? origin.kind : helper ? "Helper of " + t.parent : "In folder",
      source: source(t), hasPane: byPane.has(t.address),
      path, file, line: Number.isSafeInteger(line) && line > 0 ? line : null,
    });
  }
  const rank = p => (p.status === "blocked" ? 0 : 8) + (p.file ? 0 : 4) +
    (p.source ? 0 : p.status === "working" ? 1 : 2);
  people.sort((a, b) => rank(a) - rank(b));
  const marks = new Map();
  for (const person of people) {
    if (!person.file) continue;
    if (!marks.has(person.file)) marks.set(person.file, []);
    marks.get(person.file).push(person);
  }
  return { people, marks, source: people.find(p => p.source) };
}

// Keep the link's origin on the file that opened this comparison, even when
// the same agent later points at a different file. A live mark takes priority.
export function pointer({ marks, source }, file, link, target) {
  const marked = marks.get(file);
  if (marked) return { person: marked[0], extra: marked.length - 1, line: marked[0].line };
  if (!source || !link || (link.file !== file.path && link.file !== file.old)) return null;
  if (link.mode !== target.mode || (link.base || null) !== (target.base || null) ||
      (link.head || null) !== (target.head || null)) return null;
  return { person: source, fromLink: true, line: link.line, side: link.side };
}
