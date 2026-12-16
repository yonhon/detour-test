// 通った場所の覚え書き（src/places.mjs）のテスト。見回し（lookAround）はブラウザーが要るので、field_plan で流して確かめる
import assert from "node:assert/strict";
import { test } from "node:test";
import { lookAroundOf } from "../src/app.mjs";
import { decisionState } from "../src/decide.mjs";
import { controlsOf, placeMemory, similarity } from "../src/places.mjs";
import { parseTree } from "../src/screen.mjs";

const read = (lines, more = {}) => ({ path: "/", modal: false, statuses: [], pageText: "", ...parseTree(lines.join("\n")), ...more });
const header = ['- button "今日"', '- button "日程"', '- button "収支"'];
const start = read([...header, '- button "＋ 入力する"', '- button "拡大"', '- button "縮小"']);

test("場所: 部品の顔ぶれが大きく違う画面だけを覚え、始めの画面にない部品を添える", () => {
  const memory = placeMemory(start);
  assert.equal(memory.lines(), null, "始めの画面のほかに場所がなければ渡さない");
  // 1 つ増えただけの画面は、同じ場所
  assert.equal(memory.add(read([...header, '- button "＋ 入力する"', '- button "拡大"', '- button "縮小"', '- button "全体"']), "tap a"), false);
  const schedule = read([...header, '- option "A 畝1"', '- button "右端に追加"', '- combobox "品目"', '- spinbutton "本数"']);
  assert.equal(memory.add(schedule, 'on the start screen, tap button "日程"'), true);
  assert.equal(memory.add(schedule, "again"), false, "覚えた場所は 2 度覚えない");
  assert.equal(memory.add(read(['- button "OK"'], { modal: true }), "dialog"), false, "窓は場所にしない");
  assert.deepEqual(memory.lines(), ['on the start screen, tap button "日程" -> controls there: button "右端に追加", combobox "品目", spinbutton "本数"']);
  assert.equal(memory.size(), 1);
});

test("似ている度合い: 押せる名前のある部品の重なり", () => {
  const a = controlsOf(start);
  assert.equal(similarity(a, a), 1);
  assert.equal(similarity(a, controlsOf(read(['- button "x"']))), 0);
  assert.ok(Math.abs(similarity(a, controlsOf(read(header))) - 0.5) < 1e-9);
});

test("state: 通った場所があれば placesSeen として渡す", () => {
  const goal = { text: "x", values: [] };
  assert.equal(decisionState("app", goal, start, []).placesSeen, undefined);
  const state = decisionState("app", goal, start, [], ["p1"]);
  assert.deepEqual(state.placesSeen.places, ["p1"]);
  assert.match(state.placesSeen.note, /^Screens found by tapping each control of the start screen once/);
  assert.doesNotMatch(state.placesSeen.note, /Go there/, "そこへ行けとは書かない");
});

test("見回すか: データを戻せるアプリでは既定で見回し、戻せないアプリで --look-around なら止める", () => {
  const resets = { name: "a", resets: true };
  const keeps = { name: "b" };
  assert.equal(lookAroundOf(resets, {}), true);
  assert.equal(lookAroundOf(resets, { "no-look-around": undefined }), false);
  assert.equal(lookAroundOf(keeps, {}), false);
  assert.equal(lookAroundOf(keeps, { "no-look-around": undefined }), false);
  assert.throws(() => lookAroundOf(keeps, { "look-around": undefined }), /resets: true/);
});
