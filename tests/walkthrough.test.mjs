import { test } from "node:test";
import assert from "node:assert/strict";
import { destination, liveSource, reference, snippet, snippetRange, sourceRange } from "../app/mods/walkthrough/model.js";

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

test("a tall excerpt stays in one literal block even when it contains Markdown fences", () => {
  const code = "  ~~~~\t\n<img src='x'>\n" + "\t😀\n".repeat(160) + "x".repeat(2000) + "\n";
  const block = snippet({ path: "note.md", code });
  assert.equal(block.markdown, "~~~~~\n" + code + "\n~~~~~");
  assert.deepEqual(snippetRange(block, { start: 0, end: block.markdown.length }),
    { start: 0, end: code.length });
  assert.equal(snippetRange(block, { start: 0, end: 3 }), null);
  assert.equal(snippetRange(block, null), null);
});

test("selecting a repeated expression maps to the exact captured lines after wrapping", () => {
  const code = 'const s = "😀"; // if\nreturn s;\n' + "a".repeat(250) + "\nreturn s;";
  const step = { code, path: "test.js", start: 4, end: 7 };
  const block = snippet(step);
  const start = block.markdown.lastIndexOf("return s;");
  const selection = snippetRange(block, { start, end: start + 9 });
  assert.equal(reference({ title: "Test", steps: [step] }, 0, selection),
    "Step 1 (test.js:7) in “Test” — return s;");
  assert.deepEqual(block.highlights.map(h => block.markdown.slice(h.start, h.end)),
    ["const", '"😀"', "return", "return"]);
});
