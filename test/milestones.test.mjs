// 途中の目印（src/milestones.mjs）と、その表・確かめのテスト。ページは使わず、check が読む値を手で変える
import assert from "node:assert/strict";
import { test } from "./test-api.mjs";
import { checkApp } from "../src/app.mjs";
import { judgeFindings, judgeReport } from "../src/judge-check.mjs";
import { milestoneState, milestoneTracker } from "../src/milestones.mjs";
import { milestoneTable } from "../src/report.mjs";

// 目印は page.flags を見る。page は手で変える
const goal = {
  milestones: [
    { name: "窓", check: (page) => page.flags.open },
    { name: "日付", check: (page) => page.flags.date },
    { name: "保存", check: (page) => page.flags.saved },
  ],
};

test("目印: 初めて満たした手と、同時に満たした数のいちばん多い所を残す", async () => {
  const page = { flags: { open: false, date: false, saved: false } };
  const marks = milestoneTracker(goal);
  await marks.update(0, page);
  page.flags.open = true;
  await marks.update(1, page);
  page.flags.date = true;
  await marks.update(2, page);
  // 窓を閉じて保存すると、窓と日付の目印は消える
  Object.assign(page.flags, { open: false, date: false, saved: true });
  await marks.update(3, page);
  assert.deepEqual(marks.result(), {
    passed: [
      { name: "窓", step: 1 },
      { name: "日付", step: 2 },
      { name: "保存", step: 3 },
    ],
    best: 2,
    bestStep: 2,
    total: 3,
  });
});

test("目印: 判定が投げたら満たしていないとし、誤りを残す。目印のない目的は記録に欄を作らない", async () => {
  const broken = { milestones: [{ name: "異常", check: () => { throw new Error("no locator\nmore"); } }] };
  assert.deepEqual(await milestoneState(broken, {}), [{ ok: false, error: "no locator" }]);
  const marks = milestoneTracker(broken);
  await marks.update(0, {});
  assert.deepEqual(marks.result().passed, [{ name: "異常", step: null, error: "no locator" }]);
  const none = milestoneTracker({});
  await none.update(0, {});
  assert.equal(none.result(), undefined);
});

test("目印の表: 目的と動かし手ごとに、満たした回と同時に満たした数の平均。数えない回は入れない", () => {
  const run = (n, steps, best, result = "stuck") => ({
    driver: "jev",
    goal: "g1",
    run: n,
    result,
    steps: [],
    milestones: { passed: steps.map((step, i) => ({ name: ["窓", "日付", "保存"][i], step })), best, bestStep: 1, total: 3 },
  });
  const table = milestoneTable([run(1, [1, 2, null], 2), run(2, [1, null, null], 1), run(3, [1, 1, 1], 3, "jev:unreachable"), { driver: "jev", goal: "g2", run: 1, result: "stuck", steps: [] }]);
  assert.match(table, /\| g1 \| Jev \| 窓 2\/2、日付 1\/2、保存 0\/2 \| 1\.5 \/ 3 \|/);
  assert.doesNotMatch(table, /g2/);
  assert.equal(milestoneTable([{ driver: "jev", goal: "g1", run: 1, result: "stuck", steps: [] }]), null);
});

test("判定の確かめ: 目印が最初の画面で満たせば指摘し、手順ごとの値を表に出す", () => {
  const result = {
    goal: "g1",
    start: false,
    reach: true,
    misses: [{ name: "保存しない", reached: false }],
    milestones: { names: ["窓", "保存"], start: [true, false], reach: [false, true], misses: [{ name: "保存しない", end: [true, false] }] },
  };
  assert.deepEqual(judgeFindings([result]).map((f) => [f.script, f.kind]), [["目印「窓」", "milestone-start"]]);
  const report = judgeReport([result]);
  assert.match(report, /\| 窓 \| ○ \| ・ \| ○ \|/);
  assert.match(report, /\| 保存 \| ・ \| ○ \| ・ \|/);
});

test("アプリの部品: milestones は { name, check } の並び", () => {
  const app = { name: "a", description: "d", fresh: async () => {}, ready: async () => {}, goals: { g1: { text: "t", reached: async () => false, milestones: [{ name: "x" }] } } };
  assert.throws(() => checkApp(app), /goals\.g1 の milestones は/);
  app.goals.g1.milestones = [{ name: "x", check: async () => true }];
  assert.equal(checkApp(app), app);
});
