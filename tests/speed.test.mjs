import assert from "node:assert/strict";
import test from "node:test";
import { follow, isFlick, paceOf, settleTime } from "../src/utils/fling.ts";
import { atMost } from "../src/utils/speedLog.ts";
import { strongTheme, themes, themeVariables } from "../src/theme/themes.ts";
import { contrast } from "../src/theme/own.ts";

test("only the last moments of a finger count as its speed", () => {
  const points = [];
  for (const [at, place] of [[0, 0], [300, 10], [350, 60], [400, 110]]) follow(points, place, at);
  assert.equal(paceOf(points, 400), 1);
  assert.equal(paceOf(points, 700), 0, "it stood still before it let go");
  assert.equal(isFlick(40, 1), true);
  assert.equal(isFlick(10, 1), false, "a tap");
  assert.equal(isFlick(40, -1), false, "it turned back");
  assert.equal(settleTime(300, 0, 200), 200);
  assert.ok(settleTime(300, 5, 200) < 200 && settleTime(300, 50, 200) >= 110);
});

test("the speed page tells the value most of the list stays under", () => {
  assert.equal(atMost([], 0.95), null);
  assert.equal(atMost(Array.from({ length: 100 }, (_, index) => index + 1), 0.95), 95);
});

test("high contrast can be read in every theme, by day and by night", () => {
  for (const theme of themes.map(strongTheme)) for (const night of [false, true]) {
    const side = night ? theme.night : theme.day, name = `${theme.id} ${night ? "night" : "day"}`;
    for (const ground of [side.bg, side.card, side.field, side.soft]) {
      for (const part of ["ink", "muted", "accent"]) assert.ok(contrast(side[part], ground) >= 6.9, `${name} ${part}`);
    }
    assert.ok(contrast(side.on, side.accent) >= 4.5, `${name} button words`);
    assert.ok(contrast(side.line, side.card) >= 2.95, `${name} lines`);
    for (const [colour] of side.grad.matchAll(/#[0-9a-f]{6}/gi)) assert.ok(contrast("#ffffff", colour) >= 6.9, `${name} own bubble`);
    assert.ok(contrast("#ffffff", theme.badge) >= 4.5, `${name} badge`);
    assert.ok(Object.keys(themeVariables(theme, night)).length > 5);
  }
});
