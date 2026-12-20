import test from "node:test";
import assert from "node:assert/strict";
import {
  rankDefaults,
  configSchema,
  nameSchema,
  preset,
  emblem,
  week,
} from "../lib/game-config";
import { classify } from "../lib/wars/classes";
import { compare, formatSol } from "../lib/live";

test("Username syntax, admin limits and 8 by 8 emblems", () => {
  for (const s of [
    "_User",
    "User_",
    "aa",
    "Pixel__West",
    "abc$",
    "1".repeat(21),
  ])
    assert(!nameSchema.safeParse(s).success);
  assert.equal(nameSchema.parse("Pixel_West1"), "Pixel_West1");
  assert(!configSchema.safeParse({ godlike: 6 }).success);
  assert(!configSchema.safeParse({ USER: 12, PRO: 10 }).success);
  for (let i = 0; i < 6; i++)
    assert.equal(emblem.parse(preset(i)).pixels.length, 64);
});
test("ISO weeks are UTC based, including the year boundary", () => {
  assert.equal(week(new Date("2021-01-01T23:59:59Z")), "2020-W53");
  assert.equal(week(new Date("2021-01-04T00:00:00Z")), "2021-W01");
  assert.equal(week(new Date("2025-12-29T00:00:00Z")), "2026-W01");
});
test("Seven contiguous price bands and class precedence", () => {
  assert.equal(rankDefaults.length, 7);
  for (const [i, r] of rankDefaults.entries()) {
    if (i > 0)
      assert.equal(
        Math.round(rankDefaults[i - 1].maxUsd! * 100) + 1,
        r.minUsd * 100,
      );
  }
  assert.equal(classify(500000, 90, 50), "GOAT");
  assert.equal(classify(100000, 10, 80), "WHALE");
  assert.equal(classify(499.99, 99, 50), "BROKE");
  assert.equal(classify(500, 62, 80), "SNIPER");
  assert.equal(classify(500, 60, 80), "DEGEN");
  assert.equal(classify(500, 60, 80, [{ key: "WHALE", minUsd: 500 }]), "WHALE");
});
test("Band4Band retains one lamport above the JS safe integer range", () => {
  const match = compare({
    slot: 4,
    time: "",
    lamports: ["9007199254740992", "9007199254740993"],
  });
  assert.equal(match.winner, 1);
  assert.equal(match.gap, "0.000000001");
  assert.equal(formatSol("0"), "0.00");
  assert.equal(
    compare({ slot: 5, time: "", lamports: ["0", "0"] }).winner,
    null,
  );
});
