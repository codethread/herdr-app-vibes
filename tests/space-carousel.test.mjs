import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { distance, track, wrap } from "../app/mods/space-carousel/track.js";

test("mac-stats receives both arrows even with a terminal focused", () => {
  const keys = JSON.parse(readFileSync(new URL("../app/keys.json", import.meta.url)));
  for (const [key, action] of [["cmd-left", "prev"], ["cmd-right", "next"]]) {
    assert.equal(keys["layout:mac-stats"][key], "space-carousel." + action);
    assert.equal(keys.terminal[key], undefined);
    assert.equal(keys.global[key], key === "cmd-left" ? "send:\u0001" : "send:\u0005");
  }
});

test("both arrows keep their direction through wrap, including two spaces", () => {
  for (const count of [2, 3, 4, 8]) {
    for (let from = 0; from < count; from++)
      for (const step of [-1, 1])
        assert.equal(distance(from, wrap(from + step, count), count, step), step);
  }
});

test("direct selection takes the shorter route and ties follow list order", () => {
  assert.equal(distance(6, 1, 7), 2);
  assert.equal(distance(1, 6, 7), -2);
  assert.equal(distance(0, 2, 4), 2);
  assert.equal(distance(2, 0, 4), -2);
  assert.equal(distance(0, 0, 1), 0);
});

test("the resting deck shows unique spaces and has a neighbour ready at each edge", () => {
  for (const count of [2, 3, 9]) {
    for (const width of [320, 484, 644]) {
      const cards = track(width, count);
      assert.equal(cards[0].left + cards[0].width, 0);
      assert.equal(cards.at(-1).left, width);
      const shown = cards.slice(1, -1);
      assert.equal(shown.length, Math.min(count, 3));
      assert.equal(new Set(shown.map(card => wrap(card.pos, count))).size, shown.length);
      for (let i = 1; i < cards.length; i++)
        assert.ok(cards[i - 1].left + cards[i - 1].width < cards[i].left);
    }
  }
});
