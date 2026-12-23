// 2 段の問いの作りと、答えの読み方のテスト。Jev は呼ばず、決まった答えを返す偽物を使う
import assert from "node:assert/strict";
import { test } from "node:test";
import { NONE, actionSpace, actionText, changeNote, chooseWithJev, decisionState, flatActions, operationQuestion, targetQuestion } from "../src/decide.mjs";
import { parseTree } from "../src/screen.mjs";

const TREE = ['- button "Add account"', '- button "Delete" [disabled]', '- textbox "Name"', '- link "Budget":', "  - /url: /budget", "- text: Accounts"].join("\n");
const screen = { path: "/accounts", modal: false, ...parseTree(TREE) };
const goal = { text: 'Add an account named "Wallet".', values: ["Wallet"] };

test("操作ごとの対象: 押せない部品は入れず、入力欄は値ごとに type と submit を作る", () => {
  const space = actionSpace(screen, goal.values);
  assert.deepEqual(space.operations, ["tap", "type", "submit", "escape", "enter", "back"]);
  assert.deepEqual(space.targets.tap.map((t) => t.key), ["e1", "e3", "e4"]);
  assert.deepEqual(space.targets.type.map((t) => [t.key, t.value]), [["e3v1", "Wallet"]]);
  assert.match(space.targets.type[0].text, /^\[e3\] textbox "Name" <- "Wallet"$/);
  assert.equal(flatActions(space).length, 3 + 1 + 1 + 3);
});

test("値のない目的では type と submit を出さない", () => {
  assert.deepEqual(actionSpace(screen, []).operations, ["tap", "escape", "enter", "back"]);
});

test("1 問目は操作と終わりの答え、2 問目は対象と none。どちらの問いの文にも目的と直前の操作が入る", () => {
  const space = actionSpace(screen, goal.values);
  const history = [{ action: "tap [e1]", result: "nothing changed" }];
  const q1 = operationQuestion(goal, space, history);
  assert.deepEqual(Object.keys(q1.options), ["tap", "type", "submit", "escape", "enter", "back", "done", "failed", "blocked"]);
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

  const back = await chooseWithJev(fakeJev(["back"]), "app", goal, screen, space, []);
  assert.equal(back.op, "back");
  assert.equal(back.asked.length, 1, "戻るは対象を尋ねない");
  assert.equal(actionText(back), "press the browser's Back");

  const target = await chooseWithJev(fakeJev(["tap", "e1"]), "app", goal, screen, space, []);
  assert.equal(target.asked[1].top[0].text, '[e1] button "Add account"', "対象の問いの上位には候補の文も残す");
  assert.equal(target.asked[0].top[0].text, undefined);
});

test("failed は入力を促す知らせを含まず、できなかったという知らせを含む、と問いに書く", () => {
  const q1 = operationQuestion(goal, actionSpace(screen, goal.values), []);
  assert.match(q1.options.failed, /^The app itself reported that it could not do or save something, or it crashed\./);
  assert.match(q1.options.failed, /only asks you to choose or enter something is not a failure, and neither is having gone to the wrong place yourself/);
  assert.match(q1.task, /If you notice that you went to the wrong place or did the wrong thing, go back and do it the right way\./);
  assert.match(q1.task, /only asks you to choose or enter something tells you what to do next: do it\. A message saying the app could not do or save something means the goal failed\./);
});

test("changeNote: 出た知らせ、開いた窓、新しい部品を書く", () => {
  const read = (tree, more = {}) => ({ path: "/", modal: false, hash: tree, statuses: [], ...parseTree(tree), ...more });
  const before = read('- button "Save"\n- button "Cancel"');
  assert.equal(changeNote(before, before), "nothing changed");
  const after = read('- button "Save"\n- button "Cancel"\n- button "試験菜"', { statuses: ["作物名を選んでください。"] });
  assert.equal(changeNote(before, after), 'the screen changed; new message: "作物名を選んでください。"; new controls: button "試験菜"');
  const opened = read('- button "OK"', { modal: true });
  assert.equal(changeNote(before, opened), "the screen changed; a dialog opened", "窓が開いたときは部品を並べない");
  const many = read(Array.from({ length: 10 }, (_, i) => `- link "l${i}"`).join("\n"), { path: "/other" });
  assert.equal(changeNote(before, many), "the screen changed; now at /other; 10 new controls; 2 controls gone");
  const same = read('- button "Save"\n- button "Cancel"', { hash: "x", statuses: ["前からの知らせ"] });
  assert.equal(changeNote({ ...before, statuses: ["前からの知らせ"] }, same), "the screen changed", "前からある知らせは新しくない");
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

test("対象が上限を超えたら、選ぶ欄の項目を後ろから落とし、終わりのボタンは残す", () => {
  const target = (role, i) => ({ key: `${role}${i}`, element: { index: `${role}${i}`, role, name: "" }, text: `${role}${i}` });
  const tap = [target("button", 0), ...Array.from({ length: 300 }, (_, i) => target("option", i)), target("button", 1)];
  const q = targetQuestion({ text: "g" }, { targets: { tap } }, "tap", []);
  const keys = Object.keys(q.options);
  assert.equal(keys.length, 255);
  assert.equal(q.omitted, 48);
  assert.deepEqual([keys[0], keys[1], keys[252], keys[253], keys[254]], ["button0", "option0", "option251", "button1", NONE]);
  // 上限ちょうどなら、何も落とさない
  const all = targetQuestion({ text: "g" }, { targets: { tap: tap.slice(48) } }, "tap", []);
  assert.equal(Object.keys(all.options).length, 255);
  assert.equal(all.omitted, 0);
});
