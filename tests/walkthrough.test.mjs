import { test } from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { destination, liveSource, openRequest, openTarget, reference, sourceRange, tabHistory } from "../app/mods/walkthrough/model.js";

test("a link can only name a capture and one of the three viewers", () => {
  const key = "1234567890abcdef", base = "https://walk.localhost/" + key + "/";
  for (const viewer of ["herdr", "nvim", "zed"])
    assert.deepEqual(destination(base + viewer), { viewer, key });
  for (const viewer of ["", "vim", "herdr?pane=p1", "../nvim", "zed#2"])
    assert.equal(destination(base + viewer), null);
  assert.equal(destination("https://example.com/" + key + "/herdr"), null);
});

test("the origin matches only the original terminal lifetime", () => {
  const t = { address: "t1", state: "live", created_ms: 554 };
  const origin = { terminal: "t1", created: 554 };
  assert.equal(liveSource(origin, [{ ...t, address: "t2" }, t]), t);
  assert.equal(liveSource(origin, [{ ...t, state: "finished" }, { ...t, created_ms: 999 }]), undefined);
});

test("source selection uses UTF-16, never a nearest match", () => {
  const step = { start: 2, end: 3, code: "line\nnext" };
  const file = "😀\r\nline\r\nnext\r\n";
  const range = sourceRange(file, step);
  assert.deepEqual(range.selection, { start: 3, end: 12 });
  assert.equal(range.value.slice(range.selection.start, range.selection.end), step.code);
  assert.equal(sourceRange("before\n" + file, step), null);
  assert.equal(sourceRange("a\n", {start: 2, end: 2, code: ""}), null);
});

test("a follow-up points at the selected lines or at the full step", () => {
  const walk = { title: "Call", steps: [{path: "a.py", start: 40, end: 42, code: "a\nb\nc", why: "caller"}] };
  assert.equal(reference(walk, 0, { start: 2, end: 4 }), "Step 1 (a.py:41) in “Call” — b");
  assert.equal(reference(walk, 0, { start: 2, end: 2 }), "Step 1 (a.py:40-42) in “Call” — caller");
});

test("soft wrapping leaves the native selection in original source coordinates", () => {
  const code = 'const s = "😀";\nreturn s;\n' + "a".repeat(250) + "\nreturn s;";
  const step = { code, path: "test.js", start: 4, end: 7 };
  const selection = { start: code.lastIndexOf("return s;"), end: code.length };
  assert.equal(reference({ title: "Test", steps: [step] }, 0, selection),
    "Step 1 (test.js:7) in “Test” — return s;");
});

const agents = [
  { tab: "a", pane: "p1", terminal: "t1", cwd: "/repo" },
  { tab: "b", pane: "p2", terminal: "t2", cwd: "/repo" },
];
const viewer = { tab: "a", pane: "view-a", mod: "walkthrough" };

test("the drawer follows the capture tab and only backfills exact legacy origins", () => {
  const live = [{ state: "live", address: "t1", created_ms: 123 }];
  const rows = [
    { key: "new", origin: { tab: "a", terminal: "closed" } },
    { key: "other", origin: { tab: "b", terminal: "t2" } },
    { key: "legacy", origin: { terminal: "t1", created: 123 } },
    { key: "recycled", origin: { terminal: "t1", created: 100 } },
    { key: "external", origin: null },
  ];
  assert.deepEqual(tabHistory(rows, "a", agents, live), [rows[0], rows[2]]);
  assert.deepEqual(tabHistory(rows, "b", agents, live), [rows[1]]);
  assert.deepEqual(tabHistory(rows, "a", agents, [], "legacy"), [rows[0], rows[2]]);
  assert.deepEqual(tabHistory(rows, undefined, agents, live), []);
});

test("an existing viewer is reused only in its own tab, independent of agent focus", () => {
  const all = [...agents, viewer, { tab: "a", pane: "p3", terminal: "t3" }];
  assert.deepEqual(openTarget(all, "a", "p3", "next"), {
    name: "pane.focus", args: { pane: "view-a" },
  });
  assert.deepEqual(openTarget(all, "b", "p2", "next"), {
    name: "pane.split",
    args: { pane: "p2", direction: "right", mod: "walkthrough", props: {tab: "b", walk: "next"} },
  });
  assert.equal(openTarget(all, "b", "p1", "next"), null);
});

test("only one shown copy handles an open request, including when zoomed or off-tab", () => {
  const all = [...agents, viewer];
  const key = "1234567890abcdef", command = "open:p1:" + key;
  assert.deepEqual(openRequest(command, all, "a"), { tab:"a", pane:"p1", key, receiver:"viewer" });
  assert.equal(openRequest(command, agents, "a").receiver, "drawer");
  assert.equal(openRequest(command, all, "b").receiver, "drawer");
  assert.equal(openRequest(command, [{...agents[0], zoomed:true}, viewer], "a").receiver, "drawer");
  assert.equal(openRequest(command, [agents[0], {...viewer, zoomed:true}], "a").receiver, "viewer");
  assert.equal(openRequest("open:stale:" + key, all, "a"), null);
  assert.equal(openRequest("open:p1:../bad", all, "a"), null);
});

test("adopted terminal links open a walkthrough and reuse it on the next click", () => {
  const pane = "adopt:p:t1", key = "1234567890abcdef";
  const source = { ...agents[0], pane };
  const command = "open:" + pane + ":" + key;
  assert.deepEqual(openRequest(command, [source], "a"), { tab: "a", pane, key, receiver: "drawer" });
  assert.equal(openRequest(command, [source, viewer], "a").receiver, "viewer");
  assert.equal(openRequest(command, agents, "a"), null);
  assert.equal(openRequest(command + ":bad", [source], "a"), null);
});

test("both personal layouts route Cmd-clicks to the local Zed walkthrough launcher", () => {
  const read = path => JSON.parse(readFileSync(new URL("../app/" + path, import.meta.url)));
  const url = "https://walk.localhost/1234567890abcdef/zed";
  const rules = read("mods/walkthrough/mod.json").link_handlers;
  assert.ok(rules.some(rule => rule.kind === "url" && new RegExp(rule.pattern).test(url)));
  for (const name of ["mac-stats", "sunset"])
    assert.ok(read("layouts/" + name + ".json").link_handlers.includes("walkthrough"));
  assert.equal(destination(url).viewer, "zed");
});
