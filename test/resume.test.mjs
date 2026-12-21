// 試しの回の並びと、止まった試しの続き（src/resume.mjs）のテスト。記録は手で書いた小さなもの
import assert from "node:assert/strict";
import { test } from "./test-api.mjs";
import { planOf, resumeArgs, resumePlan, runKey } from "../src/resume.mjs";

const OPTIONS = { drivers: ["jev", "random"], goals: ["g1", "g2"], steps: 15, runs: 2, baselineRuns: 1, seed: 3, detourRate: 0.3, fault: null, latency: 0 };
const names = (plan) => plan.map(runKey).map((key) => key.replaceAll("\t", " "));

test("回の並び: 回の番号ごとに、目的の順、動かし手の順。でたらめは baselineRuns 回", () => {
  assert.deepEqual(names(planOf(OPTIONS)), ["jev g1 1", "random g1 1", "jev g2 1", "random g2 1", "jev g1 2", "jev g2 2"]);
  assert.deepEqual(names(planOf({ ...OPTIONS, runs: 1, baselineRuns: 2 })), ["jev g1 1", "random g1 1", "jev g2 1", "random g2 1", "random g1 2", "random g2 2"]);
  assert.deepEqual(names(planOf({ ...OPTIONS, drivers: ["chaos"], goals: ["g1"], runs: 2 })), ["chaos g1 1", "chaos g1 2"]);
});

test("続き: Jev の都合で止まった回と、流していない回を流し、ほかの回（届かなかった回、道具の誤り）は残す", () => {
  const run = (driver, goal, n, result, extra = {}) => ({ driver, goal, run: n, result, steps: [], lookAround: true, options: OPTIONS, ...extra });
  const records = [run("jev", "g1", 1, "reached"), run("random", "g1", 1, "stuck"), run("jev", "g2", 1, "tool-error"), run("random", "g2", 1, "limit"), run("jev", "g1", 2, "jev:rejected")];
  const plan = resumePlan(records);
  assert.deepEqual(plan.options, OPTIONS);
  assert.equal(plan.lookAround, true);
  assert.deepEqual(names(plan.kept), ["jev g1 1", "random g1 1", "jev g2 1", "random g2 1"]);
  assert.deepEqual(names(plan.todo), ["jev g1 2", "jev g2 2"]);
  const unreachable = resumePlan([...records.slice(0, 4), run("jev", "g1", 2, "jev:unreachable"), run("jev", "g2", 2, "reached")]);
  assert.deepEqual(names(unreachable.todo), ["jev g1 2"], "rejected のほかの Jev の都合も流し直す");
  assert.equal(resumePlan([run("jev", "g1", 1, "reached", { lookAround: false })]).lookAround, false);
  assert.equal(resumePlan([{ ...run("jev", "g1", 1, "reached"), lookAround: undefined }]).lookAround, false);
});

test("続き: 引数を探すのは、options を持つ最初の回。どの回も持たない記録（0.2.1 まで）なら null", () => {
  const old = { driver: "jev", goal: "g1", run: 1, result: "reached", steps: [] };
  assert.equal(resumePlan([old]), null);
  assert.deepEqual(resumePlan([old, { ...old, run: 2, options: { ...OPTIONS, runs: 3 } }]).options.runs, 3);
});

test("続きの引数: 記録の引数を、試しの本体の形（文字）に直す。見回しのあり・なしと、仕込む不具合も", () => {
  assert.deepEqual(resumeArgs(OPTIONS, true), { drivers: "jev,random", goals: "g1,g2", steps: "15", runs: "2", "baseline-runs": "1", seed: "3", "detour-rate": "0.3", latency: "0", "look-around": undefined });
  const chaos = resumeArgs({ ...OPTIONS, drivers: ["chaos"], fault: "undo-wrong", latency: 500 }, false);
  assert.equal(chaos.fault, "undo-wrong");
  assert.equal(chaos.latency, "500");
  assert.ok("no-look-around" in chaos);
  assert.ok(!("look-around" in chaos));
});
