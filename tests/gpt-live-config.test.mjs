import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, lstatSync } from "node:fs";

const app = new URL("../app/", import.meta.url);
const read = path => JSON.parse(readFileSync(new URL(path, app)));

test("mac-stats toggles the hidden drawer bundled with this checkout", () => {
  assert.ok(lstatSync(new URL("mods/gpt-live", app)).isDirectory());
  const find = node => node.id === "gpt-live" ? node : node.children?.map(find).find(Boolean);
  const drawer = find(read("layouts/mac-stats.json"));
  assert.deepEqual(drawer, read("../examples/drawer.json"));
  assert.equal(drawer.hidden, true);
  assert.equal(read("keys.json")["layout:mac-stats"]["cmd-shift-g"], "layout.toggle:" + drawer.id);
});
