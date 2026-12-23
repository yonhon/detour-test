// 広く探す: 戻るで起きる例外を見つけて縮めるか（作り物のアプリは test/explore-fixture.mjs）
import assert from "node:assert/strict";
import { test } from "node:test";
import { runExplore } from "../src/run-explore.mjs";
import { fixtureApp, skip } from "./explore-fixture.mjs";

test("戻るで起きる例外を見つけて縮め、書き込みの手に印を付ける", { timeout: 300000 }, async (t) => {
  if (skip) {
    t.skip(skip);
    return;
  }
  const app = fixtureApp("", "Save a note.");
  // 速い区切りを 1 つ挟む（速い 40、ふつう 40、速い 40、確かめる 40）
  const { runs, breaks } = await runExplore(app, { minutes: 5, steps: 80, "settled-minutes": 5, "settled-steps": 80, segment: 40, "fast-segment": 40, quiet: 100, shrink: 20 });
  assert.ok(breaks.some((f) => f.kind === "exception" && /popped back/.test(f.detail)), "戻るの例外を見つける");
  const segments = runs.filter((r) => typeof r.run === "number");
  assert.ok(segments.some((r) => r.steps.some((s) => s.act?.op === "back")), "戻るを押す");
  assert.ok(segments.some((r) => r.novel?.length), "書き込みの手に印を付ける");
  assert.deepEqual(segments.map((r) => (r.fast ? "fast" : r.checked ? "checked" : "plain")), ["fast", "fast", "plain", "checked"]);
  // 速い区切りには、新しい書き込みの印を付けない（replay --late の道筋にしない）
  assert.ok(segments.filter((r) => r.fast).every((r) => !r.novel));
  const small = runs.find((r) => r.shrunk && /popped back/.test(r.shrunk.finding));
  assert.ok(small, "縮めた回がある");
  // 要る手は「Next を押す」と「戻る」。速さに関わらず出る
  const ops = small.steps.map((s) => (s.act.op === "back" ? "back" : `${s.act.op} ${s.act.name}`));
  assert.ok(ops.includes("tap Next") && ops.at(-1) === "back", ops.join(" / "));
  assert.ok(small.steps.length <= 3, ops.join(" / "));
  assert.equal(small.shrunk.humanPace, true);
});
