// 記録の比べの読み込み（src/run-compare.mjs）のテスト。記録は手で書いた小さなもの
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { UsageError } from "../src/args.mjs";
import { readTrialRecord, runCompare } from "../src/run-compare.mjs";

const dir = mkdtempSync(join(tmpdir(), "detour-compare-"));
const file = (name, value) => {
  const path = join(dir, name);
  writeFileSync(path, JSON.stringify(value));
  return path;
};
const run = (driver, result) => ({ driver, goal: "g1", run: 1, result, steps: [] });

test("scenario・chaos の記録を読み、動かし手の前の名前（detour）を今の名前（chaos）に読み替える", () => {
  assert.deepEqual(readTrialRecord(file("old.json", [run("detour", "reached")])).map((r) => r.driver), ["chaos"]);
});

test("回の並びでない記録（返事の時期の確かめ、下見）と、目的のない回は、使い方の誤りで止める", () => {
  for (const [name, value] of [["timing.json", { app: {}, results: [] }], ["survey.json", { tally: {} }], ["bad.json", [{ driver: "fuzz", steps: [] }]]]) {
    assert.throws(() => readTrialRecord(file(name, value)), (e) => e instanceof UsageError && e.message.includes(name));
  }
});

test("runCompare は、2 つの記録を、ファイルの名前と、--goals・--drivers の絞り込みで比べる", () => {
  const before = file("before.json", [run("jev", "reached"), { ...run("jev", "reached"), goal: "g2" }]);
  const after = file("after.json", [run("jev", "stuck"), { ...run("jev", "reached"), goal: "g2" }]);
  const lines = [];
  const log = console.log;
  console.log = (text) => lines.push(text);
  try {
    runCompare({ goals: "g1", drivers: "jev" }, [before, after]);
  } finally {
    console.log = log;
  }
  const text = lines.join("\n");
  assert.match(text, /^基準: before\.json（/);
  assert.match(text, /\| g1 \| Jev \| 1\/1 → 0\/1 ← /);
  assert.doesNotMatch(text, /\| g2 /);
});
