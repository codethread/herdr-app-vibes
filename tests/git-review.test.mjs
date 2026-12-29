import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { parseLink, makeLink } from "../app/mods/git-review/links.js";
import { wrap, parsePatch, reflow, nearestRow } from "../app/mods/git-review/diff.js";
import { repository } from "../app/mods/git-review/git.js";
import { activity, originOf, pointer } from "../app/mods/git-review/activity.js";
import { remember, reviewPanel } from "../app/mods/git-review/panel-model.js";

for (const name of ["mac-stats", "sunset"]) test(`${name} shares the right panel between Review, Files and Changes`, () => {
  const root = JSON.parse(readFileSync(new URL(`../app/layouts/${name}.json`, import.meta.url)));
  const work = root.children.find(c => c.id === "work");
  const header = work.children.find(c => c.id === "work-header");
  assert.equal(header.children[0].content.mod, "sheet-tabs");
  assert.deepEqual(header.children[1].content, { mod: "git-review", props: { toggle: true } });
  const sheet = work.children.find(c => c.id === "work-body").children.find(c => c.id === "sheet");
  const panel = sheet.children.find(c => c.id === "panel");
  const stack = panel.children.find(c => c.id === "panel-body");
  assert.deepEqual(stack.children.map(c => c.id), ["files", "changes", "review"]);
  assert.equal(reviewPanel(root), "hidden");
  panel.hidden = false;
  for (const id of ["changes", "review", "files"]) {
    stack.active = id;
    assert.equal(reviewPanel(root), id === "review" ? "visible" : "hidden");
  }
  stack.children.pop();
  assert.equal(reviewPanel(root), null);
});

test("tab navigation remembers a deleted line and origin without retaining patches", () => {
  const origin = { terminal: "t1", created: 7 };
  const view = { target: { mode: "staged" }, cwd: "/repo", on: "mac", origin,
    file: { path: "a.js" }, selected: 0, patch: { rows: [{ a: { number: 19 } }] },
    viewed: new Map([["b.js", "hash"]]), context: 3, link: null };
  const saved = remember(view);
  assert.equal(saved.mode, "staged");
  assert.equal(saved.origin, origin);
  assert.equal(saved.file, "a.js");
  assert.equal(saved.line, 19);
  assert.equal(saved.side, "before");
  assert.equal(saved.viewed.get("b.js"), "hash");
  assert.equal("patch" in saved, false);
  assert.equal(remember({ requested: "b.js", line: 4 }).line, 4);
});

function repo(t) {
  const root = mkdtempSync(join(tmpdir(), "review-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  function exec(command, args, { cwd }) {
    const result = spawnSync(command, args, { cwd, encoding: "utf8", env: {
      ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" } });
    assert.ifError(result.error);
    return { ...result, code: result.status };
  }
  function git(...args) {
    const { code, stderr, stdout } = exec("git", args, { cwd: root });
    assert.equal(code, 0, stderr);
    return stdout;
  }
  git("init", "-q", "-b", "main");
  git("config", "user.name", "Review Test");
  git("config", "user.email", "review@example.invalid");
  mkdirSync(join(root, "src"));
  return { ...repository(exec, join(root, "src"), null), git,
    write: (path, value) => writeFileSync(join(root, path), value) };
}

test("links round-trip filenames, anchors, refs and comparisons", () => {
  for (const url of [
    "https://review.localhost/",
    "https://review.localhost/src/left%20%23%3F%25.ts#L123",
    "https://review.localhost/a?mode=staged#L2",
    "https://review.localhost/removed.js?mode=last&side=before#L4",
    "https://review.localhost/?base=feature%2Fone&head=HEAD",
  ]) assert.equal(makeLink(parseLink(url)), url);
  assert.equal(parseLink("https://review.localhost.example.com/file"), null);
  assert.throws(() => parseLink("https://review.localhost/%2E%2E/path"));
  assert.throws(() => parseLink("https://review.localhost/?head=main"));
  assert.throws(() => parseLink("https://review.localhost/?mode=unrelated"));
  assert.throws(() => parseLink("https://review.localhost/a#L0"));
  assert.throws(() => parseLink("https://review.localhost/a?side=typo#L7"));
});

test("a deleted line stays on Before when the same number exists on After", () => {
  const { rows } = parsePatch("@@ -4,2 +4 @@\n-removed\n still here");
  assert.equal(rows[nearestRow(rows, 4, "before")].a.text, "removed");
  assert.equal(rows[nearestRow(rows, 4)].b.text, "still here");
});

test("a link identifies the original live terminal and comparison without claiming a file mark", () => {
  const term = { address: "t1", state: "live", created_ms: 10, cwd: "/project", program: { name: "Claude Code" } };
  const file = { path: "src/run.ts" };
  const origin = originOf("t1", "Link source", [term]);
  const link = parseLink("https://review.localhost/src/run.ts#L42");
  const find = info => activity({ origin, root: "/project", files: [file] }, [{ ...term, ...info }], [], []);
  const live = find({});
  assert.equal(origin.program, "Claude Code");
  assert.equal(live.source.address, "t1");
  assert.equal(live.marks.size, 0);
  const point = pointer(live, file, link, { mode: "all" });
  assert.ok(point.fromLink);
  assert.equal(point.line, 42);
  assert.equal(pointer(live, file, link, { mode: "staged" }), null);
  assert.equal(pointer(live, file, link, { mode: "all", base: "HEAD~1" }), null);
  assert.equal(pointer(live, { path: "other.ts" }, link, link), null);
  assert.equal(pointer(live, file, null, link), null);
  assert.equal(find({ state: "finished" }).people.length, 0);
  assert.equal(find({ created_ms: 11 }).people.length, 0);
  assert.equal(originOf("unknown", "Link source", [term]), null);
});

test("folder activity prioritises blockers and shows explicit marks, helpers and agent reports", () => {
  const file = { path: "src/main.ts", old: "src/run.ts" };
  const other = { path: "test.ts" };
  const term = { state: "live", cwd: "/project", status: "working" };
  const terminals = [
    { ...term, address: "t1", labels: { "review.file": file.old, "review.line": "8" } },
    { ...term, address: "t2", cwd: "/project/src", parent: "t1", status: "blocked",
      report: { state: "blocked", kind: "question", msg: "Include new files?" },
      labels: { "review.task": "Check the default", "review.file": file.path, "review.line": "21" } },
    { ...term, address: "t3", report: { app: "tool", progress: 65, msg: "Checking the tests" } },
    { ...term, address: "t4", labels: { "review.file": "unrelated", "review.line": "-5" } },
    { ...term, address: "t5", status: null, labels: { "review.task": "Read the docs" } },
  ];
  const origin = originOf("t1", "Link source", terminals);
  const info = activity({ origin, root: "/project", files: [file, other] }, terminals,
    [{ address: "t1", title: "Agent title", program: { name: "Codex" } }], [{ terminal: "t1", cwd: "/project" }]);
  assert.equal(info.people[0].status, "blocked");
  assert.equal(info.people[0].kind, "Helper of t1");
  assert.equal(info.people[0].title, "Check the default");
  assert.equal(info.people[0].message, "Include new files?");
  assert.equal(info.people[0].blocker, "question");
  assert.equal(info.people[0].hasPane, false);
  assert.equal(info.source.title, "Agent title");
  assert.equal(info.source.program, "Codex");
  assert.equal(info.source.hasPane, true);
  assert.equal(info.marks.size, 1);
  const link = parseLink("https://review.localhost/test.ts#L17");
  const mark = pointer(info, file, link, link);
  assert.equal(mark.extra, 1);
  assert.equal(mark.line, 21);
  assert.equal(mark.person.address, "t2");
  assert.equal(pointer(info, other, link, link).line, 17);
  assert.equal(pointer(info, file, { ...link, file: file.path }, link).line, 21);
  const byAddress = new Map(info.people.map(p => [p.address, p]));
  assert.equal(byAddress.get("t3").title, "Checking the tests");
  assert.equal(byAddress.get("t3").progress, 65);
  assert.equal(byAddress.get("t4").file, undefined);
  assert.equal(byAddress.get("t4").line, null);
  assert.equal(byAddress.get("t5").title, "Read the docs");
});

test("source and helper marks cannot cross machines, sibling paths or live directory changes", () => {
  const file = { path: "README.md" };
  const t = { state: "live", cwd: "/repo", labels: { "review.file": file.path } };
  const terms = [
    { ...t, address: "t1" }, { ...t, address: "t2", cwd: "/repo-two" },
    { ...t, address: "t3", parent: "t1", foreground: { cwd: "/elsewhere" } },
    { ...t, address: "remote/t1" }, { ...t, address: "remote/t4", parent: "t1" },
  ];
  const origin = originOf("t1", "Link source", terms);
  const info = activity({ origin, root: "/repo", files: [file] }, terms, [], [{ terminal: "t1", cwd: "/other" }]);
  assert.deepEqual(info.people.map(p => p.address), ["t1", "t3", "remote/t4"]);
  assert.equal(info.marks.size, 0);
  const remote = activity({ root: "/repo", on: "remote", files: [file] }, terms, [], []);
  assert.deepEqual(remote.marks.get(file).map(p => p.address), ["remote/t1", "remote/t4"]);
});

test("HEAD, index, working tree, untracked, literal pathspecs and binary data", async t => {
  const { git, write, scan, patch } = repo(t);
  const filename = "src/[a] file #1.ts";
  write(filename, "const n = 1;\n");
  git("add", ".");
  const initial = await scan({ mode: "staged" });
  assert.equal(parsePatch(await patch(initial, initial.files[0], 3)).add, 1);
  git("commit", "-qm", "first");
  write(filename, "const n = 2;\n");
  git("add", ".");
  write(filename, "const n = 3;\n");
  write("src/a file #1.ts", "new file\n");
  write("data.bin", Buffer.from([0, 1, 2]));
  const status = () => git("status", "--porcelain=v1", "-z");
  const before = status();
  for (const [mode, from, to, count] of [["all", 1, 3, 3], ["staged", 1, 2, 1], ["unstaged", 2, 3, 3]]) {
    const repo = await scan({ mode });
    assert.equal(repo.files.length, count);
    const text = await patch(repo, repo.files.find(f => f.path === filename), 3);
    assert.ok(text.includes("-const n = " + from + ";\n+const n = " + to + ";"));
    if (count > 1) {
      const fresh = repo.files.find(f => f.path === "src/a file #1.ts");
      assert.ok(fresh.fresh);
      assert.equal(parsePatch(await patch(repo, fresh, 3)).add, 1);
      assert.match(await patch(repo, repo.files.find(f => f.path === "data.bin"), 3), /Binary files/);
    }
  }
  assert.equal(status(), before);
});

test("agent commit range, rename, deletion, first commit and invalid refs", async t => {
  const { git, write, scan, patch } = repo(t);
  write("original", "content\n"); write("obsolete", "deleted\n");
  git("add", "."); git("commit", "-qm", "before");
  assert.deepEqual((await scan({ mode: "last" })).files.map(f => f.status), ["A", "A"]);
  git("mv", "original", "new name"); git("rm", "-q", "obsolete");
  git("commit", "-qm", "after");
  write("unrelated", "not part of commit range\n");
  for (const opts of [{ mode: "last" }, { mode: "all", base: "HEAD~1", head: "HEAD" }]) {
    const repo = await scan(opts);
    assert.equal(repo.files.length, 2);
    const rename = repo.files.find(f => f.status === "R");
    assert.equal(rename.old, "original");
    assert.equal(rename.path, "new name");
    assert.match(await patch(repo, rename, 3), /rename to new name/);
    const deleted = repo.files.find(f => f.status === "D");
    assert.equal(parsePatch(await patch(repo, deleted, 3)).del, 1);
  }
  await assert.rejects(scan({ mode: "all", base: "--help" }));
});

test("wrapping keeps original text, aligned rows, numbers and inline syntax", () => {
  const long = "a".repeat(17003) + "END";
  const next = 'const key = "' + long + '"';
  const diff = parsePatch(['@@ -7,2 +7,3 @@', '-const key = "old"', '+' + next, '+// see 文字',
    ' context', '@@ -30 +31 @@', '-before', '+after', '\\ No newline at end of file'].join("\n"));
  assert.deepEqual([diff.add, diff.del, diff.hunks.length], [3, 2, 2]);
  assert.equal(nearestRow(diff.rows, 31), diff.changes[1]);
  for (const columns of [17, 41, 90, 175]) {
    const { rows } = reflow(diff, "src/demo.ts", columns);
    const b = rows.filter(r => r.index === diff.changes[0]).map(r => r.b);
    const parts = b.map(x => x.runs.map(r => r.text).join(""));
    assert.equal(parts.join(""), next);
    assert.ok(parts.every(x => x.length <= columns));
    assert.equal(b.filter(x => x.number).length, 1);
    assert.ok(b[0].runs.some(r => r.kind === "keyword" && r.text === "const"));
    assert.ok(b[1].runs.some(r => r.strong && r.kind === "string"));
    assert.equal(rows.find(r => r.a?.number === 8).b.number, 9);
    assert.ok(rows.at(-1).b.runs.length);
  }
  assert.deepEqual(wrap("文字ab", 2), ["文", "字", "ab"]);
  assert.deepEqual(wrap("e\u0301👩‍💻a", 2), ["e\u0301", "👩‍💻", "a"]);
});

test("all lines survive a large addition and no-newline markers do not shift numbering", () => {
  const text = Array.from({ length: 2500 }, (_, i) => "+item" + i).join("\n");
  const diff = parsePatch("@@ -0,0 +1,2500 @@\n" + text + "\n\\ No newline at end of file");
  assert.equal(diff.rows.at(-1).b.number, 2500);
  assert.ok(diff.rows.at(-1).b.eof);
  assert.equal(reflow(diff, "long.js", 50).rows.length, 2501);
});
