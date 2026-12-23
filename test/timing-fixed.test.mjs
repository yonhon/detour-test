// 返事の時期の確かめ: 正しく作った版を指摘しないか（作り物のアプリは test/timing-fixture.mjs）
import assert from "node:assert/strict";
import { test } from "node:test";
import { runTiming } from "../src/run-timing.mjs";
import { app, kindsOf, QUIET, RECORD, serve, skip } from "./timing-fixture.mjs";

test("正しく作った版では、どの形も指摘しない", { timeout: 180000 }, async (t) => {
  if (skip) {
    t.skip(skip);
    return;
  }
  serve("fixed");
  const results = await runTiming(app, {}, [RECORD], { quiet: QUIET });
  assert.equal(results[0].controlError, undefined);
  assert.deepEqual(kindsOf(results), { "late-response": [], reversed: [], "double-action": [], "navigate-away": [], lagged: [] });
  // 試す手は、bug の版と同じだけ見つかっている（何も試さずに指摘なし、ではない）。返事を 1 手遅らせる形は、問い合わせのある手の全部
  for (const [form, f] of Object.entries(results[0].forms)) assert.equal(f.tried.length, form === "lagged" ? 2 : 1, form);
});
