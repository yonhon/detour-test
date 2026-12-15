// 記録の再生の部品（手の形、対象の探し方、比べ方）のテスト。要素の表と記録は手で書いたもの
import assert from "node:assert/strict";
import { test } from "node:test";
import { actOf, startDiff, choiceOf, currentDrivers, findTarget, hasActs, masked, replayLine, replayable, reproduced, shapeHash, stepMatch } from "../src/replay.mjs";

const el = (index, role, name, nth) => ({ index, role, name, nth, operations: ["tap"] });
const SCREEN = [el("e1", "button", "Menu", 0), el("e2", "button", "View notes", 1), el("e3", "button", "View notes", 2), el("e4", "textbox", "Name:", 0)];

test("actOf は、対象を役割・名前と、同じ役割と名前の中での順番で記録する", () => {
  assert.deepEqual(actOf({ op: "tap", target: { element: SCREEN[2] } }, SCREEN), { op: "tap", role: "button", name: "View notes", ordinal: 1 });
  assert.deepEqual(actOf({ op: "type", target: { element: SCREEN[3], value: "Rent" } }, SCREEN), { op: "type", role: "textbox", name: "Name:", ordinal: 0, value: "Rent" });
  assert.deepEqual(actOf({ op: "escape" }, SCREEN), { op: "escape" });
});

test("findTarget は、前に行が増えて番号と位置がずれても、同じ部品を探す", () => {
  const later = [el("e1", "button", "Menu", 0), el("e2", "button", "Added row", 1), el("e3", "button", "View notes", 2), el("e4", "button", "View notes", 3)];
  assert.equal(findTarget(later, { role: "button", name: "View notes", ordinal: 1 }).index, "e4");
  assert.equal(findTarget(later, { role: "button", name: "Gone", ordinal: 0 }), null);
  assert.equal(findTarget(later, { role: "button", name: "View notes", ordinal: 2 }), null);
});

test("数字と ID を伏せて比べる。名前の金額が変わっても同じ部品を探す", () => {
  assert.equal(masked("Bank of America 2,198.11"), "Bank of America #");
  assert.equal(masked("Ally Savings -132.05"), "Ally Savings #");
  assert.equal(masked("/accounts/ec904b85-d799-4cf1-8fd3-8226364912b2"), "/accounts/<id>");
  assert.equal(shapeHash("/budget", '- link "All accounts 89,320.61"'), shapeHash("/budget", '- link "All accounts 46,679.37"'));
  assert.notEqual(shapeHash("/budget", '- link "All accounts 1"'), shapeHash("/budget", '- link "On budget 1"'));
  const today = [el("e1", "button", "353.60", 0), el("e2", "button", "373.15", 1)];
  const other = [el("e1", "button", "12.00", 0), el("e2", "button", "-5.10", 1), el("e3", "button", "8.00", 2)];
  const act = actOf({ op: "tap", target: { element: today[1] } }, today);
  assert.deepEqual(act, { op: "tap", role: "button", name: "373.15", ordinal: 1 });
  assert.equal(findTarget(other, act).index, "e2");
});

test("choiceOf は、記録した手を行う形に戻す。対象がなければ null", () => {
  assert.deepEqual(choiceOf({ op: "enter" }, SCREEN), { op: "enter" });
  assert.deepEqual(choiceOf({ op: "submit", role: "textbox", name: "Name:", ordinal: 0, value: "Rent" }, SCREEN), { op: "submit", target: { element: SCREEN[3], value: "Rent" } });
  assert.equal(choiceOf({ op: "tap", role: "link", name: "Budget", ordinal: 0 }, SCREEN), null);
});

test("再生するのは、手を行った手と寄り道。合う対象なしや Jev の都合は飛ばす", () => {
  assert.equal(replayable({ act: { op: "escape" }, outcome: "ok" }), true);
  assert.equal(replayable({ detour: "reload", outcome: "ok" }), true);
  assert.equal(replayable({ outcome: "none" }), false);
  assert.equal(replayable({ outcome: "jev:unreachable" }), false);
  assert.equal(hasActs({ steps: [{ chosen: "tap [e1] button" }] }), false);
  assert.equal(hasActs({ steps: [{ act: { op: "escape" } }] }), true);
});

test("stepMatch は、できたかどうかの種類と、手のあとの画面を比べる", () => {
  assert.deepEqual(stepMatch({ outcome: "ok", shape: "a" }, { outcome: "ok", shape: "a" }), { outcome: true, screen: true });
  assert.deepEqual(stepMatch({ outcome: "failed: x", shape: "a" }, { outcome: "failed: y", shape: "b" }), { outcome: true, screen: false });
  assert.deepEqual(stepMatch({ outcome: "ok", shape: "a" }, { outcome: "tool-miss", shape: "a" }), { outcome: false, screen: true });
});

const RUN = {
  driver: "chaos",
  goal: "g2",
  run: 1,
  result: "stuck",
  start: "s0",
  findings: [{ kind: "console" }, { kind: "reload-screen" }],
  steps: [
    { step: 1, act: { op: "tap" }, outcome: "ok", shape: "s1" },
    { step: 2, outcome: "none" },
    { step: 3, detour: "reload", outcome: "ok", shape: "s2" },
  ],
};

test("記録どおりなら reproduced。届いたかは、記録の止め方（stuck、limit）でなく届いたかで比べる", () => {
  const same = { result: "not reached", steps: [{ step: 1, outcome: "ok", shape: "s1" }, { step: 3, outcome: "ok", shape: "s2" }], findings: [{ kind: "reload-screen" }, { kind: "console" }, { kind: "console" }] };
  assert.equal(reproduced(RUN, same), true);
  assert.match(replayLine(RUN, same), /2 \/ 2 手、手のあとの画面が記録と同じ 2、手のできが違う 0、not reached（記録 stuck）、指摘の種類は記録と同じ/);
});

test("アプリとは別のサーバーのエラーは比べない", () => {
  const steps = [{ step: 1, outcome: "ok", shape: "s1" }, { step: 3, outcome: "ok", shape: "s2" }];
  assert.equal(reproduced(RUN, { result: "not reached", steps, findings: [...RUN.findings, { kind: "http", external: true }] }), true);
});

test("ずれた所と、止めたわけを言う", () => {
  const off = { result: "not reached", steps: [{ step: 1, outcome: "ok", shape: "x" }, { step: 3, missing: "button \"Menu\" の 1 個目" }], findings: [] };
  assert.equal(reproduced(RUN, off), false);
  const line = replayLine(RUN, off);
  assert.match(line, /指摘の種類が違う（記録 console, reload-screen、再生 なし）/);
  assert.match(line, /3 手目の対象が見つからないので止めた/);
  assert.match(line, /画面が最初にずれたのは 1 手目/);
  assert.match(replayLine(RUN, { startDiffers: true, steps: [], findings: [] }), /始めの画面が記録と違う/);
  assert.equal(reproduced(RUN, { result: "reached", steps: [{ step: 1, outcome: "ok", shape: "s1" }, { step: 3, outcome: "ok", shape: "s2" }], findings: RUN.findings }), false);
});

test("始めの画面が違えば、記録にだけある行と、いまだけある行を出す", () => {
  const d = startDiff('- link "Budget"\n- alert: Welcome', '- link "Budget"\n- button "Close"');
  assert.deepEqual(d, { onlyRecorded: ["- alert: Welcome"], onlyNow: ['- button "Close"'] });
  assert.equal(startDiff(undefined, "x"), null);
  const line = replayLine(RUN, { startDiffers: true, startDiff: d, steps: [], findings: [] });
  assert.match(line, /記録にだけある行: - alert: Welcome\n  いまだけある行: - button "Close"/);
});

test("足して打つ手は、記録の手と、再生する手の両方で append を持つ", () => {
  const element = { role: "spinbutton", name: "Days" };
  const act = actOf({ op: "type", target: { element, value: "9", append: true } }, [element]);
  assert.deepEqual(act, { op: "type", role: "spinbutton", name: "Days", ordinal: 0, value: "9", append: true });
  assert.equal(choiceOf(act, [element]).target.append, true);
  assert.equal(actOf({ op: "type", target: { element, value: "9" } }, [element]).append, undefined);
});

test("currentDrivers: 2026-12-15 までの記録の動かし手の名前を、今の名前に読み替える", () => {
  const old = [{ driver: "detour", run: 1 }, { driver: "explore", run: 2 }, { driver: "jev", run: 3 }, { driver: "constructor", run: 4 }];
  assert.deepEqual(currentDrivers(old).map((r) => r.driver), ["chaos", "fuzz", "jev", "constructor"]);
  assert.equal(old[0].driver, "detour");
});
