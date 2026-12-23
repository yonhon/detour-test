// 広く探す（src/explore.mjs、src/run-explore.mjs）の決め事のテスト（画面なし）。全体は、作り物のアプリで explore-back、
// explore-races、explore-carry の test.mjs が見る
import assert from "node:assert/strict";
import { test } from "node:test";
import { EDGE_VALUES, isWrite, markNovel, newMemo, pickAction, pickValueFor, shrink, signatureOf, STREAK, trimToNovel, valuePool, writeKey } from "../src/explore.mjs";
import { randomOf } from "../src/random.mjs";
import { actOf, choiceOf } from "../src/replay.mjs";
import { pickRuns } from "../src/run-timing.mjs";

const element = (index, role, name, operations) => ({ index, role, name, operations });

test("手は、戻る・進むを行き先があるときだけ選び、打つ値は目的の値と境目の値とでたらめな文字から選ぶ", () => {
  const screen = { elements: [element("e1", "button", "Save", ["tap"]), element("e2", "textbox", "Name", ["tap", "type", "submit"]), element("e3", "button", "Gone", [])] };
  const pool = ["Cheese", "2026-11-09"];
  const ops = {};
  const values = new Set();
  const random = randomOf(7);
  for (let i = 0; i < 3000; i += 1) {
    const nav = { back: i % 2 === 0, forward: false };
    const choice = pickAction(random, screen, nav, pool);
    ops[choice.op] = (ops[choice.op] ?? 0) + 1;
    // 押せない部品（operations が空）は選ばない
    assert.notEqual(choice.target?.element.name, "Gone");
    if (choice.op === "back") assert.ok(nav.back);
    if (choice.target?.value !== undefined) values.add(choice.target.value);
  }
  assert.equal(ops.forward, undefined);
  assert.ok(ops.back > 30 && ops.escape > 30 && ops.enter > 30 && ops.tap > 500 && ops.type > 500 && ops.submit > 50, JSON.stringify(ops));
  assert.ok(values.has("Cheese") && values.has("2026-11-09") && values.has(EDGE_VALUES[0]));
  assert.ok([...values].some((v) => !pool.includes(v) && !EDGE_VALUES.includes(v)), "でたらめな文字もある");
  // 押せる部品がなければ、戻るか、何もしない
  assert.deepEqual(pickAction(() => 0.9, { elements: [] }, { back: true }, []), { op: "back" });
  assert.equal(pickAction(() => 0.9, { elements: [] }, { back: false }, []), null);
});

// 選んだ回数だけを写した覚え（前に打った欄は持たない）
const newMemoWith = (memo) => ({ used: new Map(memo.used), last: null });

test("覚えを渡すと、選んだ回数の少ない部品を選びやすく、前に打った欄には続けて足して打つ", () => {
  // 押してばかりの 9 個の部品と、まだ押していない 1 個の切り替え（名前の数字は伏せて数えるので、名前は文字で分ける）
  const buttons = Array.from({ length: 9 }, (_, i) => element(`e${i + 1}`, "button", `Row ${"ABCDEFGHI"[i]}`, ["tap"]));
  const screen = { path: "/#master/crops", elements: [...buttons, element("e10", "tab", "Days", ["tap"])] };
  const memo = newMemo();
  const random = randomOf(3);
  for (let i = 0; i < 900; i += 1) {
    pickAction(random, { ...screen, elements: buttons }, { back: false }, [], memo);
  }
  let tabs = 0;
  for (let i = 0; i < 100; i += 1) {
    const choice = pickAction(random, screen, { back: false }, [], newMemoWith(memo));
    if (choice.target?.element.name === "Days") tabs += 1;
  }
  // 同じ重みなら 1/10。回数の重みをかける半分の手では、選んだ回数が 100 回ほどの部品より 10 倍ほど重く、半分ほどが切り替え
  assert.ok(tabs > 15 && tabs < 45, `tabs=${tabs}`);

  // 前の手で打った欄が画面にあれば、STREAK の割合で同じ欄に足して打つ
  const field = element("e1", "spinbutton", "", ["tap", "type"]);
  const form = { path: "/#master/work-days", elements: [field, ...buttons] };
  let streaks = 0;
  let typed = 0;
  const memo2 = newMemo();
  for (let i = 0; i < 2000; i += 1) {
    const typedBefore = memo2.last !== null;
    const choice = pickAction(random, form, { back: false }, [], memo2);
    if (typedBefore) {
      typed += 1;
      if (choice.target?.element === field && choice.target.append) streaks += 1;
    }
  }
  assert.ok(streaks / typed > STREAK - 0.1 && streaks / typed < STREAK + 0.25, `${streaks}/${typed}`);
  // 覚えを渡さなければ、続けて打たない（last を持たない）
  assert.equal(pickAction(() => 0.99, form, { back: false }, []).op, "tap");
});

test("打つ値は欄の種類に合わせる。数の欄には主に数字、日付の欄には主に日付", () => {
  const pool = ["Cheese", "2026-11-09", "3"];
  const random = randomOf(11);
  const many = (element) => Array.from({ length: 2000 }, () => pickValueFor(random, element, pool));
  const numbers = many({ role: "spinbutton", name: "Days" });
  const numeric = numbers.filter((v) => /^-?\d+(\.\d+)?$/.test(v));
  assert.equal(numeric.length, numbers.length, "数の欄には数だけを打つ");
  assert.ok(numbers.some((v) => v.length === 5) && numbers.includes("99999999") && numbers.includes("3"));
  const dates = many({ role: "textbox", name: "開始日", value: "2026-12-01" });
  const share = dates.filter((v) => /^\d{4}-\d{2}-\d{2}$/.test(v)).length / dates.length;
  assert.ok(share > 0.55, `日付の欄は主に日付（${share}）`);
  assert.ok(dates.some((v) => v !== "2026-11-09" && v.startsWith("2026-1")), "今の値の前後の日");
  assert.ok(dates.includes("2026-02-30"));
  // ほかの欄は今までどおり
  assert.ok(many({ role: "textbox", name: "Note" }).includes("Cheese"));
});

test("目的の値を重ねずに集め、書き込みの問い合わせを見分ける", () => {
  assert.deepEqual(valuePool({ goals: { a: { values: ["x", "y"] }, b: { values: ["y", "z"] }, c: {} } }), ["x", "y", "z"]);
  assert.ok(isWrite("POST") && isWrite("patch") && !isWrite("GET") && !isWrite("OPTIONS"));
});

test("戻る・進むの手は、対象なしで記録して再生する", () => {
  assert.deepEqual(actOf({ op: "back" }, []), { op: "back" });
  assert.deepEqual(choiceOf({ op: "forward" }, []), { op: "forward" });
});

test("それまでの区切りに出ていない書き込みの手に印を付け、その手までに切る", () => {
  const act = (name) => ({ op: "tap", role: "button", name });
  const seen = new Set();
  const first = [{ act: act("Save 12"), chosen: "save", writes: 1 }, { act: act("Open"), chosen: "open" }];
  assert.deepEqual(markNovel(first, seen), ["save"]);
  // 名前の数字だけが違う部品は、同じ書き込み。寄り道の手は数えない
  const second = [{ act: act("Save 8"), chosen: "save", writes: 1 }, { act: act("Delete"), chosen: "delete", writes: 2 }, { act: act("Open"), chosen: "open" }, { act: act("Undo"), chosen: "undo", writes: 1, detour: "cancel" }];
  assert.deepEqual(markNovel(second, seen), ["delete"]);
  assert.equal(seen.has(writeKey(act("Save 99"))), true);
  assert.deepEqual(trimToNovel({ steps: second }).steps.map((s) => s.chosen), ["save", "delete"]);
  assert.equal(trimToNovel({ steps: [{ chosen: "x" }] }), null);
});

test("replay --late は、新しい書き込みのある区切りだけを、その手までに切って使う", () => {
  const act = (name, extra = {}) => ({ act: { op: "tap", role: "button", name, ordinal: 0 }, chosen: name, ...extra });
  const run = (n, steps, extra = {}) => ({ driver: "fuzz", goal: null, run: n, result: "explored", steps, ...extra });
  const records = [
    run(1, [act("Open"), act("Save", { writes: 1, novelWrite: true }), act("Close")], { novel: ["Save"] }),
    run(2, [act("Open"), act("Close")]),
    run(3, [act("Open"), act("Save", { writes: 1 }), act("Delete", { detour: "cancel" })], { checked: true }),
  ];
  const { use, skipped } = pickRuns(records, {}, { name: "x" });
  assert.deepEqual(use.map((r) => [r.run, r.steps.map((s) => s.chosen)]), [[1, ["Open", "Save"]]]);
  assert.match(skipped.join("\n"), /fuzz - run2: 新しい書き込みの手がない区切り/);
  assert.match(skipped.join("\n"), /fuzz - run3: 寄り道つきの回は使わない/);
  // --all なら、書き込みのない区切りも、切らずに使う
  assert.deepEqual(pickRuns(records, { all: undefined }, { name: "x" }).use.map((r) => [r.run, r.steps.length]), [[1, 3], [2, 2]]);
});

test("手の並びを、異常が出るのに要る手だけに縮める", async () => {
  const items = Array.from({ length: 30 }, (_, i) => i);
  let calls = 0;
  const { items: left, tries } = await shrink(items, async (list) => {
    calls += 1;
    return list.includes(4) && list.includes(21);
  }, 100);
  assert.deepEqual(left, [4, 21]);
  assert.equal(tries, calls);
  // 試す回数の上限で止まる
  assert.equal((await shrink(items, async () => false, 5)).tries, 5);
  assert.equal(signatureOf({ kind: "exception", detail: "x is 12 at id 3f2a1b2c-0000-4000-8000-000000000000\nmore" }), "exception: x is # at id <id>");
});
