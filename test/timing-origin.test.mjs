// 返事の時期の確かめ: API が別の出どころのアプリ（作り物のアプリは test/timing-fixture.mjs）
import assert from "node:assert/strict";
import { test } from "node:test";
import { runTiming } from "../src/run-timing.mjs";
import { app, base, kindsOf, QUIET, RECORD, serve, skip } from "./timing-fixture.mjs";

test("API が別の出どころでも、apiOrigins を出せば同じく指摘する", { timeout: 180000 }, async (t) => {
  if (skip) {
    t.skip(skip);
    return;
  }
  const api = base.replace("127.0.0.1", "localhost").replace(/\/$/, "");
  serve("bug", api);
  const results = await runTiming({ ...app, apiOrigins: () => [api] }, {}, [RECORD], { quiet: QUIET });
  assert.equal(results[0].controlError, undefined);
  assert.deepEqual(kindsOf(results), {
    "late-response": ["input-changed"],
    reversed: ["stale-response"],
    "double-action": ["double-action"],
    "navigate-away": ["write-mismatch"],
    lagged: [],
  });
});
