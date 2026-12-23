// 返事の時期の確かめ: 異常を持つ版を、4 つの形が指摘するか（作り物のアプリは test/timing-fixture.mjs）
import assert from "node:assert/strict";
import { test } from "node:test";
import { runTiming } from "../src/run-timing.mjs";
import { app, kindsOf, QUIET, RECORD, serve, skip } from "./timing-fixture.mjs";

test("競り合いの異常を持つ版では、4 つの形がそれぞれ指摘する", { timeout: 180000 }, async (t) => {
  if (skip) {
    t.skip(skip);
    return;
  }
  serve("bug");
  const results = await runTiming(app, {}, [RECORD], { quiet: QUIET });
  assert.equal(results[0].controlError, undefined);
  assert.deepEqual(kindsOf(results), {
    "late-response": ["input-changed"],
    reversed: ["stale-response"],
    "double-action": ["double-action"],
    "navigate-away": ["write-mismatch"],
    lagged: [],
  });
});
