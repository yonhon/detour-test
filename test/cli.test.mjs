import { test } from "./test-api.mjs";
import assert from "node:assert/strict";
import { parseArgs, UsageError } from "../src/args.mjs";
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
  assert.equal(r("scenario --app actual").args.drivers, "jev");
  assert.equal(r("scenario --app actual --drivers jev,random").args.drivers, "jev,random");
  assert.equal(r("scenario --app actual --drivers random").args.drivers, "random");
  assert.throws(() => r("scenario --app actual --drivers detour"), /寄り道つきは chaos/);
  const chaos = r("chaos --app actual --detour-rate 0.5");
  assert.equal(chaos.run, "chaos");
  assert.deepEqual(chaos.args, { app: "actual", "detour-rate": "0.5", drivers: "chaos" });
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
  assert.throws(() => r("replay --app actual"), /再生する記録/);
});

test("使えない引数で止めたとき、コマンドごとに使える引数をすべて示す", () => {
  const known = (line) => {
    try {
      r(`${line} --nope 1`);
    } catch (error) {
      return error.message;
    }
    return "no error";
  };
  assert.equal(known("verify fit --app a"), "verify fit では使わない引数です: --nope（使えるのは --runs、--steps、--seed、--checks）");
  assert.equal(known("verify goals --app a"), "verify goals では使わない引数です: --nope（使えるのは --goals、--jobs）");
  assert.equal(known("verify faults --app a"), "verify faults では使わない引数です: --nope（使えるのは --faults）");
  assert.equal(
    known("scenario --app a"),
    "scenario では使わない引数です: --nope（使えるのは --drivers、--goals、--steps、--runs、--baseline-runs、--seed、--latency、--look-around、--no-look-around、--jobs、--resume）"
  );
  assert.equal(
    known("chaos --app a"),
    "chaos では使わない引数です: --nope（使えるのは --goals、--steps、--runs、--seed、--detour-rate、--fault、--latency、--look-around、--no-look-around、--jobs、--resume）"
  );
  assert.equal(
    known("fuzz --app a"),
    "fuzz では使わない引数です: --nope（使えるのは --minutes、--steps、--settled-minutes、--settled-steps、--segment、--fast-segment、--fast-wait、--seed、--quiet、--detour-rate、--shrink、--carry）"
  );
  assert.equal(known("replay --app a r.json"), "replay では使わない引数です: --nope（使えるのは --goals、--only、--drivers、--fault、--latency、--force、--jobs）");
  assert.equal(known("replay --app a r.json --late"), "replay --late では使わない引数です: --nope（使えるのは --goals、--only、--drivers、--forms、--all、--each）");
});

test("verify だけでは止め、replay --late に記録がなければ道筋の記録を求める", () => {
  assert.throws(() => r("verify"), /fit、goals、faults/);
  assert.throws(() => r("replay --app a --late"), /道筋に使う記録/);
});

test("記録は、どこに置いても引数から外し、-- で始まる語は記録とみなさない", () => {
  assert.deepEqual(r("replay a.json --app actual"), { run: "replay", args: { app: "actual" }, file: "a.json" });
  assert.throws(() => r("replay --app actual --x.json a.json"), /--x\.json/);
});

test("--late は replay のときだけ、返事の時期の確かめにする", () => {
  assert.throws(() => r("scenario --app actual --late"), /scenario では使わない引数です: --late/);
});

test("引数なしは使い方の一覧（終了コード 2）、--help と -h はどこにあっても使い方の一覧（終了コード 0）", () => {
  assert.deepEqual(route([], parseArgs), { run: "help", code: 2 });
  assert.deepEqual(r("--help"), { run: "help", code: 0 });
  assert.deepEqual(r("scenario --app actual -h"), { run: "help", code: 0 });
});

test("使い方の誤りは UsageError で止める", () => {
  for (const line of ["trail --app a", "verify --app a", "scenario --app a --nope 1", "scenario --app a --drivers x", "replay --app a"]) {
    assert.throws(() => r(line), UsageError, line);
  }
});

test("compare は記録を 2 つ取り、--app は要らない。--goals と --drivers だけを受け付ける", () => {
  assert.deepEqual(r("compare a.json b.json"), { run: "compare", args: {}, files: ["a.json", "b.json"] });
  assert.deepEqual(r("compare a.json --goals g1,g2 b.json --drivers jev"), { run: "compare", args: { goals: "g1,g2", drivers: "jev" }, files: ["a.json", "b.json"] });
  assert.throws(() => r("compare a.json"), (e) => e instanceof UsageError && /2 つ/.test(e.message));
  assert.throws(() => r("compare a.json b.json c.json"), (e) => e instanceof UsageError && /2 つ/.test(e.message));
  assert.throws(() => r("compare a.json b.json --runs 3"), (e) => e instanceof UsageError && e.message === "compare では使わない引数です: --runs（使えるのは --goals、--drivers）");
  assert.deepEqual(r("compare --app x a.json b.json").files, ["a.json", "b.json"], "--app はどのコマンドでも受け付ける（使わない）");
  assert.equal(r("replay --app x a.json b.json").file, "a.json", "replay は 1 つ目の記録だけを使う");
});

test("--resume は記録を 1 つ取り、--jobs のほかの引数は受け付けない（引数は記録から取る）", () => {
  assert.deepEqual(r("scenario --app x --resume runs/a.json --jobs 4").args, { app: "x", resume: undefined, jobs: "4" });
  assert.deepEqual(r("scenario --app x --resume runs/a.json"), { run: "scenario", args: { app: "x", resume: undefined }, file: "runs/a.json" });
  assert.deepEqual(r("chaos --app x --resume runs/a.json"), { run: "chaos", args: { app: "x", resume: undefined }, file: "runs/a.json" });
  assert.throws(() => r("scenario --app x --resume runs/a.json --runs 3 --goals g1"), (e) => e instanceof UsageError && e.message === "--resume は、引数を記録から取るので、--jobs のほかの引数は渡せません: --runs、--goals");
  assert.throws(() => r("scenario --app x --resume"), (e) => e instanceof UsageError && e.message === "続きを流す記録（runs/*.json）を渡してください（--resume runs/<記録>.json）");
  assert.throws(() => r("fuzz --app x --resume runs/a.json"), (e) => e instanceof UsageError && /fuzz では使わない引数です: --resume/.test(e.message));
});

test("--jobs は 1 以上の整数だけを受け付ける", () => {
  for (const good of ["4", "12"]) assert.equal(r(`scenario --app x --jobs ${good}`).args.jobs, good);
  for (const bad of ["--jobs 0", "--jobs 1.5", "--jobs many", "--jobs"]) {
    assert.throws(() => r(`replay --app x a.json ${bad}`), (e) => e instanceof UsageError && /--jobs は 1 以上の整数/.test(e.message), bad);
  }
});
