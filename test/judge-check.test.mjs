import assert from "node:assert/strict";
import { test } from "node:test";
import { judgeFindings, judgeReport } from "../src/judge-check.mjs";

const good = { goal: "g1", start: false, reach: true, misses: [{ name: "入れてから切る", reached: false }] };

test("judgeFindings: 期待どおりなら指摘なし", () => {
  assert.deepEqual(judgeFindings([good]), []);
});

test("judgeFindings: 最初から届く、届く手順で届かない、惜しい手順で届く、をそれぞれ指摘する", () => {
  const kinds = (r) => judgeFindings([{ ...good, ...r }]).map((f) => `${f.script}:${f.kind}`);
  assert.deepEqual(kinds({ start: true }), ["最初の画面:start-reached"]);
  assert.deepEqual(kinds({ reach: false }), ["届く手順:reach-missed"]);
  assert.deepEqual(kinds({ misses: [{ name: "別のカテゴリを変える", reached: true }] }), ["別のカテゴリを変える:miss-reached"]);
});

test("judgeFindings: 手順が動かないときは、判定の当否ではなく script-error にする", () => {
  const findings = judgeFindings([{ ...good, reach: { error: "Timeout" }, misses: [{ name: "x", reached: { error: "no menu" } }] }]);
  assert.deepEqual(
    findings.map((f) => [f.script, f.kind, f.message]),
    [
      ["届く手順", "script-error", "Timeout"],
      ["x", "script-error", "no menu"],
    ]
  );
});

test("judgeReport: 表に ○・×・動かない を並べ、指摘を数える", () => {
  const report = judgeReport([good, { goal: "g4", start: false, reach: true, misses: [{ name: "a", reached: true }, { name: "b", reached: { error: "e" } }] }]);
  assert.match(report, /\| g1 \| ○ \| ○ \| 入れてから切る ○ \|/);
  assert.match(report, /\| g4 \| ○ \| ○ \| a ×、b 動かない \|/);
  assert.match(report, /指摘 2 件:/);
  assert.match(judgeReport([good]), /指摘なし/);
});
