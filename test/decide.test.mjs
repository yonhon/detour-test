// 2 段の問いの作りと、答えの読み方のテスト。Jev は呼ばず、決まった答えを返す偽物を使う
import assert from "node:assert/strict";
import { test } from "node:test";
import { NONE, actionSpace, actionText, chooseWithJev, decisionState, flatActions, operationQuestion, targetQuestion } from "../src/decide.mjs";
import { parseTree } from "../src/screen.mjs";

const TREE = ['- button "Add account"', '- button "Delete" [disabled]', '- textbox "Name"', '- link "Budget":', "  - /url: /budget", "- text: Accounts"].join("\n");
const screen = { path: "/accounts", modal: false, ...parseTree(TREE) };
const goal = { text: 'Add an account named "Wallet".', values: ["Wallet"] };

test("操作ごとの対象: 押せない部品は入れず、入力欄は値ごとに type と submit を作る", () => {
  const space = actionSpace(screen, goal.values);
  assert.deepEqual(space.operations, ["tap", "type", "submit", "escape", "enter"]);
  assert.deepEqual(space.targets.tap.map((t) => t.key), ["e1", "e3", "e4"]);
  assert.deepEqual(space.targets.type.map((t) => [t.key, t.value]), [["e3v1", "Wallet"]]);
  assert.match(space.targets.type[0].text, /^\[e3\] textbox "Name" <- "Wallet"$/);
  assert.equal(flatActions(space).length, 3 + 1 + 1 + 2);
});

test("値のない目的では type と submit を出さない", () => {
  assert.deepEqual(actionSpace(screen, []).operations, ["tap", "escape", "enter"]);
});

test("1 問目は操作と終わりの答え、2 問目は対象と none。どちらの問いの文にも目的と直前の操作が入る", () => {
  const space = actionSpace(screen, goal.values);
  const history = [{ action: "tap [e1]", result: "nothing changed" }];
  const q1 = operationQuestion(goal, space, history);
  assert.deepEqual(Object.keys(q1.options), ["tap", "type", "submit", "escape", "enter", "done", "failed", "blocked"]);
  const q2 = targetQuestion(goal, space, "tap", history);
  assert.deepEqual(Object.keys(q2.options), ["e1", "e3", "e4", NONE]);
  for (const q of [q1, q2]) {
    assert.match(q.task, /Goal: Add an account named "Wallet"\./);
    assert.match(q.task, /1\. tap \[e1\] \(nothing changed\)/);
  }
});

test("対象が 255 個を超えたら、前から 254 個と none にして、残りの数を返す", () => {
  const many = Array.from({ length: 300 }, (_, i) => `- button "b${i}"`).join("\n");
  const space = actionSpace({ path: "/", modal: false, ...parseTree(many) }, []);
  const q = targetQuestion(goal, space, "tap", []);
  assert.equal(Object.keys(q.options).length, 255);
  assert.equal(q.omitted, 46);
});

test("state: 要素の表から nth を除き、画面の文と通知を入れる", () => {
  const state = decisionState("app", goal, { ...screen, modal: true }, []);
  assert.equal(state.screen.elements[0].nth, undefined);
  assert.equal(state.screen.text, "Accounts");
  assert.match(state.screen.note, /dialog is open/);
  assert.deepEqual(state.values, ["Wallet"]);
});

function fakeJev(answers) {
  const asked = [];
  return {
    asked,
    choose: async (state, task, options) => {
      const choice = answers.shift();
      assert.ok(choice in options, `${choice} は候補にない`);
      asked.push(Object.keys(options));
      return { choice, probabilities: { [choice]: 0.7 } };
    },
  };
}

test("Jev の答えを手にする: 操作と対象、none、終わりの答え、キー", async () => {
  const space = actionSpace(screen, goal.values);
  const tap = await chooseWithJev(fakeJev(["tap", "e1"]), "app", goal, screen, space, []);
  assert.equal(tap.op, "tap");
  assert.equal(tap.target.key, "e1");
  assert.equal(actionText(tap), 'tap [e1] button "Add account"');
  assert.deepEqual(tap.asked.map((a) => [a.question, a.choice]), [["operation", "tap"], ["target", "e1"]]);
  assert.match(tap.asked[0].task, /^Choose the next operation\./, "記録に残すため、問いの文も返す");
  assert.match(tap.asked[1].task, /Choose its target/);
  assert.deepEqual(tap.state, decisionState("app", goal, screen, []), "Jev に渡した状態も返す");

  const none = await chooseWithJev(fakeJev(["type", NONE]), "app", goal, screen, space, []);
  assert.equal(none.none, true);
  assert.equal(actionText(none), "type: no target fit");

  const done = await chooseWithJev(fakeJev(["done"]), "app", goal, screen, space, []);
  assert.equal(done.terminal, "done");
  assert.equal(done.asked.length, 1, "終わりの答えなら 2 問目は尋ねない");

  const escape = await chooseWithJev(fakeJev(["escape"]), "app", goal, screen, space, []);
  assert.equal(actionText(escape), "press Escape");
});

test("直前の操作の文には、押す前の状態を書かない", () => {
  const box = { path: "/", modal: false, ...parseTree('- checkbox "Off budget"\n- textbox "Name": old') };
  const space = actionSpace(box, ["New"]);
  assert.match(space.targets.tap[0].text, /checked=false/, "問いの候補には状態を書く");
  assert.equal(actionText({ op: "tap", target: space.targets.tap[0] }), 'tap [e1] checkbox "Off budget"');
  assert.equal(actionText({ op: "type", target: space.targets.type[0] }), 'type [e2] textbox "Name" <- "New"');
});

test("decisionState: 覆われた部品があれば、閉じるまで使えないと書く", () => {
  const { elements } = parseTree('- button "Save"\n- menuitem "Rename"');
  const goal = { text: "x", values: [] };
  const plain = decisionState("app", goal, { path: "/", statuses: [], pageText: "", elements }, []);
  assert.equal(plain.screen.covered, undefined);
  const covered = decisionState("app", goal, { path: "/", statuses: [], pageText: "", elements: [{ ...elements[0], covered: true, operations: [] }, elements[1]] }, []);
  assert.match(covered.screen.covered, /covered=true .* cannot be used until it closes/);
  assert.equal(covered.screen.elements[0].covered, true);
});

test("行の文字を、対象の文と手の文に出す", () => {
  const screen = parseTree(['- row:', '  - text: Mop the floor', '  - link "Track"', '- row:', '  - text: Take out the trash', '  - link "Track"'].join("\n"));
  const space = actionSpace(screen);
  assert.deepEqual(space.targets.tap.map((t) => t.text), ['[e1] link "Track", in row "Mop the floor"', '[e2] link "Track", in row "Take out the trash"']);
  assert.equal(actionText({ op: "tap", target: space.targets.tap[1] }), 'tap [e2] link "Track" in row "Take out the trash"');
});
