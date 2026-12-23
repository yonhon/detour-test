// 広く探す: 速い区切りの異常の分け方（作り物のアプリは test/explore-fixture.mjs）
import assert from "node:assert/strict";
import { test } from "node:test";
import { runExplore } from "../src/run-explore.mjs";
import { fixtureApp, skip } from "./explore-fixture.mjs";

test("速い区切りの異常を、人の速さ・返事の遅れ・速いときだけに分ける", { timeout: 600000 }, async (t) => {
  if (skip) {
    t.skip(skip);
    return;
  }
  // 速い区切りだけ（ふつうの区切りは 0 手）
  const { runs } = await runExplore(fixtureApp("races", "Use the data."), { minutes: 5, steps: 600, "settled-minutes": 0, "fast-segment": 150, shrink: 12 });
  const verdict = (pattern) => runs.find((r) => r.shrunk && pattern.test(r.shrunk.finding))?.shrunk;
  const lagged = verdict(/items/);
  assert.ok(lagged, "返事の前に Use を押す例外を縮めた");
  assert.equal(lagged.pace, "fast");
  assert.equal(lagged.humanPace, false);
  assert.ok(lagged.timing.includes("lagged"), JSON.stringify(lagged));
  const local = verdict(/finished before ready/);
  assert.ok(local, "Start のすぐあとに Finish を押す例外を縮めた");
  assert.equal(local.humanPace, false);
  assert.deepEqual(local.timing, []);
  assert.match(local.timingNote, /通信がなく|replay --late でも出ない/);
});
