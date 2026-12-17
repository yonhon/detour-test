// 記録の再生の部品（手の形、対象の探し方、比べ方）のテスト。要素の表と記録は手で書いたもの
import assert from "node:assert/strict";
import { test } from "./test-api.mjs";
import { actOf, appMismatch, startDiff, choiceOf, currentDrivers, findTarget, hasActs, masked, replayLine, replayable, reproduced, shapeHash, stepMatch } from "../src/replay.mjs";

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

// ここから下は、Mutation testing（mutation/）で、テストが気づかなかった所をふさぐテスト（2026-12-17）

test("masked: ID は大文字でも、いくつあっても伏せる。小数のない数も、いくつあっても伏せる。なければ空", () => {
  assert.equal(masked("EC904B85-D799-4CF1-8FD3-8226364912B2 / ec904b85-d799-4cf1-8fd3-8226364912b3"), "<id> / <id>");
  assert.equal(masked("Row 3 of 20"), "Row # of #");
  assert.equal(masked(undefined), "");
  assert.equal(shapeHash("/", "x").length, 12);
});

test("対象は役割も同じものを探す。戻る・進むは、対象のない手として記録し、戻す", () => {
  const screen = [el("e1", "link", "Menu", 0), el("e2", "button", "Menu", 1)];
  assert.equal(findTarget(screen, { role: "button", name: "Menu", ordinal: 0 }).index, "e2");
  assert.deepEqual(actOf({ op: "back" }, screen), { op: "back" });
  assert.deepEqual(choiceOf({ op: "forward" }, screen), { op: "forward" });
  assert.deepEqual(choiceOf({ op: "tap", role: "button", name: "Menu", ordinal: 0 }, screen), { op: "tap", target: { element: screen[1] } }, "値のない手は value を持たない");
});

test("hasActs: 手の形を持つ手が 1 つでもあれば再生できる", () => {
  assert.equal(hasActs({ steps: [{ act: { op: "escape" } }, { outcome: "none" }] }), true);
});

test("startDiff: 違う行は、それぞれ limit 行までにする", () => {
  const recorded = ["a", "b", "c", "d", "e", "f", "g"].join("\n");
  const d = startDiff(recorded, "x\ny\nz", 5);
  assert.deepEqual(d, { onlyRecorded: ["a", "b", "c", "d", "e"], onlyNow: ["x", "y", "z"] });
  assert.equal(startDiff(recorded, "", 2).onlyRecorded.length, 2);
  assert.deepEqual(startDiff("", recorded, 2).onlyNow, ["a", "b"]);
});

test("appMismatch: 別のアプリなら飛ばし、版が違えば知らせる。古い記録と、版の分からない側は比べない", () => {
  assert.deepEqual(appMismatch({ app: { name: "grocy" } }, { name: "field_plan" }), { skip: "別のアプリ（grocy）の記録なので、再生しない" });
  assert.deepEqual(appMismatch({ app: { name: "field_plan", version: "a1" } }, { name: "field_plan", version: "b2" }), { warn: "アプリの版が記録（a1）と違う（いま b2）。違いが出たら、版の違いも疑う" });
  assert.equal(appMismatch({ app: { name: "field_plan", version: "a1" } }, { name: "field_plan", version: "a1" }), null);
  assert.equal(appMismatch({ app: { name: "field_plan", version: "a1" } }, { name: "field_plan" }), null);
  assert.equal(appMismatch({ app: { name: "field_plan" } }, { name: "field_plan", version: "b2" }), null);
  assert.equal(appMismatch({}, { name: "field_plan", version: "b2" }), null, "アプリの情報を記録する前の記録");
});

test("stepMatch: できたかの種類は、コロンの前で比べる。手のあとの画面がない記録は、画面を比べない", () => {
  assert.equal(stepMatch({ outcome: "false-done" }, { outcome: "failed: x" }).outcome, false);
  assert.equal(stepMatch({ outcome: "failed: x" }, { outcome: "tool-miss" }).outcome, false);
  assert.equal(stepMatch({}, { outcome: "ok" }).outcome, false, "記録にない手は、できが違う");
  assert.equal(stepMatch({ outcome: "ok" }, { outcome: "ok", shape: "s9" }).screen, true);
});

test("replayLine: 数え方と、目的のない回、道具の誤り、違う行のない側", () => {
  const run = { driver: "fuzz", run: 4, result: "reached", steps: [1, 2, 3].map((step) => ({ step, act: { op: "tap" }, outcome: "ok", shape: `s${step}` })) };
  const replayed = { result: "reached", steps: [{ step: 1, outcome: "ok", shape: "s1" }, { step: 2, outcome: "failed: x", shape: "s2" }, { step: 3, outcome: "ok", shape: "x" }] };
  assert.equal(replayLine(run, replayed), "再生 fuzz - run4: 3 / 3 手、手のあとの画面が記録と同じ 2、手のできが違う 1、reached（記録 reached）、指摘の種類は記録と同じ（なし）、画面が最初にずれたのは 3 手目");
  assert.equal(replayLine(run, { error: "Timeout", steps: [] }), "再生 fuzz - run4: 道具の誤りで止まった。Timeout");
  assert.ok(replayLine(run, { startDiffers: true, startDiff: { onlyRecorded: [], onlyNow: ["x"] }, steps: [] }).includes("記録にだけある行: なし\n  いまだけある行: x"));
  assert.ok(replayLine(run, { startDiffers: true, startDiff: { onlyRecorded: ["y"], onlyNow: [] }, steps: [] }).endsWith("いまだけある行: なし"));
  assert.ok(replayLine(run, { startDiffers: true, startDiff: { onlyRecorded: ["a", "b"], onlyNow: ["c", "d"] }, steps: [] }).endsWith("記録にだけある行: a / b\n  いまだけある行: c / d"));
  assert.equal(replayLine(run, { startDiffers: true, steps: [] }), "再生 fuzz - run4: 始めの画面が記録と違うので、再生しない（--force で再生する）", "違う行を取っていなければ、行を足さない");
});

test("reproduced: 始めの画面、道具の誤り、見つからない対象、手の数、届いたか、指摘の種類の、どれが違っても記録どおりでない", () => {
  const steps = [{ step: 1, outcome: "ok", shape: "s1" }, { step: 3, outcome: "ok", shape: "s2" }];
  const same = { result: "not reached", steps, findings: RUN.findings };
  assert.equal(reproduced(RUN, same), true);
  assert.equal(reproduced(RUN, { ...same, startDiffers: true }), false);
  assert.equal(reproduced(RUN, { ...same, error: "x" }), false);
  assert.equal(reproduced(RUN, { ...same, steps: [steps[0], { step: 3, missing: "button" }] }), false);
  assert.equal(reproduced(RUN, { ...same, steps: [steps[0]] }), false);
  assert.equal(reproduced(RUN, { ...same, result: "reached" }), false);
  assert.equal(reproduced(RUN, { ...same, findings: [{ kind: "console" }] }), false);
});
