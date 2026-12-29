// A link chooses an existing local capture. It never supplies file paths or commands.
export function destination(url) {
  const match =
    /^https:\/\/walk\.localhost\/([a-f0-9]{16})\/(herdr|nvim|zed)$/.exec(url);
  return match && { key: match[1], viewer: match[2] };
}

export function liveSource(origin, terminals) {
  return (
    origin &&
    terminals.find(
      (t) =>
        t.state === "live" &&
        t.address === origin.terminal &&
        t.created_ms === origin.created,
    )
  );
}

// EditorState uses UTF-16 offsets, like JS strings. Refuse to select relocated code.
export function sourceRange(text, step) {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  if (
    step.end > lines.length ||
    lines.slice(step.start - 1, step.end).join("\n") !== step.code
  )
    return null;
  const start = lines
    .slice(0, step.start - 1)
    .reduce((n, line) => n + line.length + 1, 0);
  return {
    value: lines.join("\n"),
    selection: { start, end: start + step.code.length },
  };
}

// Bring the actual selection back into the conversation, without sending any input.
export function reference(walk, i, selection) {
  const step = walk.steps[i];
  let { start, end, why } = step;
  if (selection && selection.start < selection.end) {
    const quote = step.code
      .slice(selection.start, selection.end)
      .replace(/\n$/, "");
    start += step.code.slice(0, selection.start).split("\n").length - 1;
    end = start + quote.split("\n").length - 1;
    why = quote;
  }
  const path = step.path + ":" + start + (start === end ? "" : "-" + end);
  return "Step " + (i + 1) + " (" + path + ") in “" + walk.title + "” — " + why;
}

// Captures made before hwalk recorded herdr.tab need a live, exact terminal match.
export function tabHistory(rows, tab, panes, terminals, pinned) {
  if (!tab) return [];
  const here = panes.filter((p) => p.tab === tab);
  return rows.filter(({ key, origin }) => {
    if (key === pinned) return true;
    if (origin?.tab) return origin.tab === tab;
    const terminal = liveSource(origin, terminals);
    return terminal && here.some((p) => p.terminal === terminal.address);
  });
}

export function openTarget(panes, tab, sourcePane, key) {
  const here = panes.filter((p) => p.tab === tab);
  const viewer = here.find((p) => p.mod === "walkthrough");
  if (viewer) return { name: "pane.focus", args: { pane: viewer.pane } };
  const source = here.find((p) => p.pane === sourcePane);
  if (!source) return null;
  return {
    name: "pane.split",
    args: {
      pane: source.pane,
      direction: "right",
      mod: "walkthrough",
      props: { tab, walk: key },
    },
  };
}

// Herdr sends a mod command to every shown copy. Assign a single receiver.
export function openRequest(command, panes, activeTab) {
  // Adopted panes have IDs like adopt:p:t1. Only the last colon separates the capture.
  const match = /^open:(.+):([a-f0-9]{16})$/.exec(command);
  if (!match) return null;
  const [, pane, key] = match;
  const tab = panes.find((p) => p.pane === pane)?.tab;
  if (!tab) return null;
  const here = panes.filter((p) => p.tab === tab);
  const zoomed = here.find((p) => p.zoomed);
  const viewer = here.find((p) => p.mod === "walkthrough");
  const visible = tab === activeTab && viewer && (!zoomed || zoomed === viewer);
  return { tab, pane, key, receiver: visible ? "viewer" : "drawer" };
}
