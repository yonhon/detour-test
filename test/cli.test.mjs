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
  assert.throws(() => r("explore --app actual"), /verify、scenario、chaos、fuzz、replay/);
  assert.throws(() => r("replay --app actual a.json --runs 1"), /--runs/);
  assert.throws(() => r("replay --app actual"), /記録/);
});
