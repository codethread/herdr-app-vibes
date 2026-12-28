function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const match = find(child, id);
    if (match) return match;
  }
}

// The slot is optional. Other layouts can still use a standalone review tab.
export function reviewPanel(root) {
  const panel = find(root, "panel"), body = find(panel, "panel-body");
  if (!body?.children?.some(c => c.id === "review" && c.content?.mod === "git-review")) return null;
  return !panel.hidden && body.active === "review" ? "visible" : "hidden";
}

export function remember(view) {
  const selected = view.patch?.rows[view.selected];
  return { ...view.target, cwd: view.cwd, on: view.on, origin: view.origin, link: view.link,
    file: view.requested ?? view.file?.path, line: view.line ?? (selected?.b || selected?.a)?.number,
    side: view.side ?? (selected?.a && !selected.b ? "before" : null),
    viewed: view.viewed, context: view.context };
}
