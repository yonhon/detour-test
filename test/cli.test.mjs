import { test } from "node:test";
import assert from "node:assert/strict";
import { parseArgs } from "../src/args.mjs";
import { route } from "../src/cli.mjs";

const r = (line) => route(line.split(" "), parseArgs);

test("最初の語で、本体を選ぶ", () => {
  assert.equal(r("verify fit --app actual").run, "survey");
  assert.equal(r("verify goals --app actual").run, "check-goals");
  assert.equal(r("verify faults --app actual").run, "check-faults");
  assert.equal(r("fuzz --app actual").run, "fuzz");
  assert.deepEqual(r("replay --app actual a.json --only 2").args, { app: "actual", only: "2" });
  assert.equal(r("replay --app actual a.json").file, "a.json");
});

test("replay に --late を付けると、返事の時期の確かめになる", () => {
  const got = r("replay --app grocy a.json --late --forms reversed");
  assert.equal(got.run, "timing");
  assert.deepEqual(got.args, { app: "grocy", forms: "reversed" });
});

test("scenario は Jev とでたらめ、chaos は寄り道つきを流す", () => {
  assert.equal(r("scenario --app actual").args.drivers, "jev,random");
  assert.equal(r("scenario --app actual --drivers random").args.drivers, "random");
  assert.throws(() => r("scenario --app actual --drivers detour"), /寄り道つきは chaos/);
  const chaos = r("chaos --app actual --detour-rate 0.5");
  assert.equal(chaos.run, "chaos");
  assert.deepEqual(chaos.args, { app: "actual", "detour-rate": "0.5", drivers: "detour" });
});

test("replay の --drivers は、新しい名前を記録の名前に直す", () => {
  assert.equal(r("replay --app a x.json --drivers chaos,fuzz,jev").args.drivers, "detour,explore,jev");
});

test("コマンドで使わない引数は、止めて使えるものを示す", () => {
  assert.throws(() => r("scenario --app actual --random-runs 5"), /scenario では使わない引数です: --random-runs（使えるのは .*--baseline-runs/);
  assert.throws(() => r("fuzz --app actual --normal-minutes 0"), /--normal-minutes/);
  assert.throws(() => r("replay --app actual a.json --late --force"), /replay --late では使わない/);
  assert.throws(() => r("verify --app actual"), /fit、goals、faults/);
  assert.throws(() => r("verify toString --app actual"), /fit、goals、faults/);
  assert.throws(() => r("trail --app actual"), /verify、scenario、chaos、fuzz、replay/);
  assert.throws(() => r("replay --app actual"), /記録/);
});

test("前の書き方は、新しい書き方に直して知らせる", () => {
  const survey = r("survey --app actual --runs 2");
  assert.deepEqual([survey.run, survey.args], ["survey", { app: "actual", runs: "2" }]);
  assert.match(survey.notice, /verify fit/);
  const explore = r("explore --app actual --normal-minutes 0 --detour 0.1");
  assert.deepEqual([explore.run, explore.args], ["fuzz", { app: "actual", "settled-minutes": "0", "detour-rate": "0.1" }]);
  const timing = r("check-timing --app grocy a.json --runs 3");
  assert.deepEqual([timing.run, timing.args], ["timing", { app: "grocy", only: "3" }]);
  assert.match(timing.notice, /replay <記録.json> --late/);
  const replay = r("replay --app actual a.json --runs 1");
  assert.deepEqual([replay.run, replay.args], ["replay", { app: "actual", only: "1" }]);
  assert.match(replay.notice, /--only/);
  assert.equal(r("check-goals --app actual").run, "check-goals");
  assert.equal(r("check-faults --app actual").run, "check-faults");
});

test("前の trial は、動かし手で scenario と chaos に分け、混ぜたときはそのまま流す", () => {
  const random = r("trial --app actual");
  assert.deepEqual([random.run, random.args.drivers], ["scenario", "random"]);
  const both = r("trial --app actual --drivers jev,random --random-runs 5");
  assert.deepEqual([both.run, both.args], ["scenario", { app: "actual", drivers: "jev,random", "baseline-runs": "5" }]);
  const detour = r("trial --app actual --driver detour --detour 0.4");
  assert.deepEqual([detour.run, detour.args], ["chaos", { app: "actual", "detour-rate": "0.4", drivers: "detour" }]);
  const mixed = r("trial --app actual --drivers jev,detour");
  assert.deepEqual([mixed.run, mixed.args.drivers], ["trial", "jev,detour"]);
  assert.match(mixed.notice, /scenario と chaos/);
});
