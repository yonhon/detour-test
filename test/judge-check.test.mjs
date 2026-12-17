import assert from "node:assert/strict";
import { test } from "./test-api.mjs";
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

test("judgeFindings: null は届かないと読み、目印と最初の画面が動かないときは script-error・milestone-error にする", () => {
  assert.deepEqual(judgeFindings([{ ...good, start: null }]), []);
  const findings = judgeFindings([{ ...good, start: { error: "s" }, milestones: { names: ["窓"], start: [{ error: "e" }] } }]);
  assert.deepEqual(findings.map((f) => [f.script, f.kind, f.message]), [
    ["目印「窓」", "milestone-error", "e"],
    ["最初の画面", "script-error", "s"],
  ]);
});

test("judgeReport: 全文。惜しい手順のない目的、目印の表（動かない、値なし）、指摘の行", () => {
  const report = judgeReport([
    { goal: "g1", start: { error: "s" }, reach: false, misses: [] },
    {
      goal: "g2",
      start: false,
      reach: true,
      misses: [{ name: "m1", reached: false }, { name: "m2", reached: false }],
      milestones: { names: ["窓", "保存"], start: [{ error: "e" }, false], reach: [true, undefined], misses: [{ name: "m1", end: [false, { error: "x" }] }, { name: "m2" }] },
    },
    { goal: "g3", start: false, reach: true, misses: [], milestones: { names: ["x"], misses: [{ name: "n" }] } },
  ]);
  assert.equal(
    report,
    [
      "| 目的 | 最初の画面 | 届く手順 | 惜しい手順 |",
      "| --- | --- | --- | --- |",
      "| g1 | 動かない | × | （なし） |",
      "| g2 | ○ | ○ | m1 ○、m2 ○ |",
      "| g3 | ○ | ○ | （なし） |",
      "",
      "g2 の目印（○ 満たす、・ 満たさない）",
      "",
      "| 目印 | 最初の画面 | 届く手順の後 | m1 | m2 |",
      "| --- | --- | --- | --- | --- |",
      "| 窓 | 動かない | ○ | ・ | — |",
      "| 保存 | ・ | — | 動かない | — |",
      "",
      "g3 の目印（○ 満たす、・ 満たさない）",
      "",
      "| 目印 | 最初の画面 | 届く手順の後 | n |",
      "| --- | --- | --- | --- |",
      "| x | — | — | — |",
      "",
      "指摘 3 件:",
      "- g1 最初の画面: s",
      "- g1 届く手順: 届く手順の後に、届いていないと言う",
      "- g2 目印「窓」: e",
    ].join("\n")
  );
});
