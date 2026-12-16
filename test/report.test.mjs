// 結果のまとめ（1 回ごとの行、分け方、動かし手の並べ表）のテスト。結果は手で書いたもの
import assert from "node:assert/strict";
import { test } from "node:test";
import { closeCalls, compareTable, failedReport, lostness, screensOf, shortestScreens, summaryLine, tally } from "../src/report.mjs";

const step = (outcome, changed, p = 0.9) => ({ outcome, changed, actions: 10, asked: [{ top: [{ key: "x", p }] }] });
const run = (driver, goal, n, result, steps) => ({ driver, goal, run: n, result, steps });

const RESULTS = [
  run("jev", "g1", 1, "reached", [step("ok", true)]),
  run("jev", "g1", 2, "reached", [step("ok", true), step("ok", true), step("ok", true)]),
  run("random", "g1", 1, "reached", [step("ok", true), step("ok", false)]),
  run("random", "g1", 2, "limit", [step("ok", false), step("failed: x", false)]),
  run("jev", "g2", 1, "reached", [step("ok", true), step("none", false, 0.2)]),
  run("jev", "g2", 2, "jev:unreachable", [{ outcome: "jev:unreachable", actions: 10, asked: [], error: "offline" }]),
  run("random", "g2", 1, "stuck", [step("ok", false)]),
  run("random", "g2", 2, "limit", [step("ok", true)]),
  run("jev", "g3", 1, "stuck", [step("none", false)]),
  run("random", "g3", 1, "limit", [step("ok", true)]),
];

test("1 回ごとの行: Jev だけ、合う対象なしと届く前の done と迷いの印を出す", () => {
  assert.equal(
    summaryLine(RESULTS[4]),
    "Jev g2 run1: reached、2 手、手の候補 10〜10 個、画面の変わらない手 1、できなかった手 0、合う対象なし 1、届く前の done 0、確率 0.4 未満の問いを含む手 1、迷った手（上位 2 つの差 0.1 未満） 0"
  );
  assert.equal(summaryLine(RESULTS[3]), "でたらめ g1 run2: limit、2 手、手の候補 10〜10 個、画面の変わらない手 2、できなかった手 1");
  assert.match(summaryLine(RESULTS[5]), /^Jev g2 run2: Jev の都合で止まった（unreachable）、0 手のあと。offline$/);
});

test("分け方: 動かし手の名前を付けて、4 つに分ける", () => {
  const lines = tally(RESULTS).split("\n");
  assert.equal(lines[0], "届いた: 4（Jev:g1#1 Jev:g1#2 でたらめ:g1#1 Jev:g2#1）");
  assert.match(lines[1], /^迷い（行き詰まり、上限、blocked）: 5（/);
  assert.equal(lines[3], "Jev の都合（迷いに数えない）: 1（Jev:g2#2(unreachable)）");
});

test("並べ表: 目的と動かし手ごとに届いた数と平均。Jev の都合の回は数に入れない", () => {
  const table = compareTable(RESULTS);
  const rows = table.split("\n");
  assert.ok(rows.includes("| g1 | Jev | 2/2 | 2.0 | — | 0.0 | 0.0 |  |"));
  assert.ok(rows.includes("| g1 | でたらめ | 1/2 | 2.0 | — | 1.5 | — |  |"));
  assert.ok(rows.includes("| g2 | Jev | 1/1 | 2.0 | — | 1.0 | 1.0 | 1 |"), "Jev の都合の 1 回は届いた数の分母に入れず、別に書く");
  assert.ok(rows.includes("| g3 | Jev | 0/1 | — | — | 1.0 | 1.0 |  |"));
});

test("並べ表の読み方: 易しい目的、読み取りが効く目的、どちらも届かない目的", () => {
  const table = compareTable(RESULTS);
  assert.match(table, /g1: でたらめでも半分以上届く（50%）。易しい目的/);
  assert.match(table, /g2: Jev のほうがよく届く（でたらめ 0%、Jev 100%）。画面の読み取りが効いている/);
  assert.match(table, /g3: どちらも届かない。読めない所があるか、目的が難しい/);
});

test("並べ表の読み方: でたらめが少し届く目的と、Jev のほうが届かない目的にも書く", () => {
  const some = [
    run("jev", "g1", 1, "reached", [step("ok", true)]),
    run("random", "g1", 1, "reached", [step("ok", true)]),
    ...[2, 3, 4, 5].map((n) => run("random", "g1", n, "limit", [step("ok", true)])),
    run("jev", "g2", 1, "stuck", [step("none", false)]),
    run("jev", "g2", 2, "reached", [step("ok", true)]),
    run("jev", "g2", 3, "stuck", [step("none", false)]),
    run("random", "g2", 1, "reached", [step("ok", true)]),
    run("random", "g2", 2, "limit", [step("ok", true)]),
  ];
  const table = compareTable(some);
  assert.match(table, /g1: Jev のほうがよく届く（でたらめ 20%、Jev 100%）/);
  assert.match(table, /g2: でたらめでも半分以上届く（50%）/);
  const lower = compareTable([run("jev", "g9", 1, "reached", [step("ok", true)]), run("jev", "g9", 2, "stuck", [step("ok", false)]), run("jev", "g9", 3, "stuck", [step("ok", false)]), run("random", "g9", 1, "reached", [step("ok", true)]), run("random", "g9", 2, "reached", [step("ok", true)]), run("random", "g9", 3, "limit", [step("ok", true)]), run("random", "g9", 4, "limit", [step("ok", true)]), run("random", "g9", 5, "limit", [step("ok", true)])]);
  assert.match(lower, /g9: Jev がでたらめより届かない（でたらめ 40%、Jev 33%）/);
});

// 画面のハッシュ付きの回。screens は手ごとのあとの画面（null は合う対象なしなど、何も打っていない手）
const walk = (driver, goal, n, result, start, screens) => ({
  driver,
  goal,
  run: n,
  result,
  start,
  steps: screens.map((screen) => (screen ? { outcome: "ok", changed: true, actions: 5, asked: [], screen } : { outcome: "none", changed: false, actions: 5, asked: [] })),
});

test("lostness: 訪れた画面の延べ数と異なる数を数え、Smith の式で出す", () => {
  // A → B → C（最短）
  const best = walk("jev", "g1", 1, "reached", "A", ["B", "C"]);
  // A → D → A → B → B → C。合う対象なしの手は数えない
  const lost = walk("random", "g1", 1, "reached", "A", ["D", "A", null, "B", "B", "C"]);
  assert.deepEqual(screensOf(best), { S: 3, N: 3 });
  assert.deepEqual(screensOf(lost), { S: 6, N: 4 });
  assert.equal(shortestScreens([best, lost], "g1"), 3);
  assert.equal(lostness({ N: 3, S: 3, R: 3 }), 0, "最短の道は 0");
  assert.ok(Math.abs(lostness({ N: 4, S: 6, R: 3 }) - Math.sqrt((4 / 6 - 1) ** 2 + (3 / 4 - 1) ** 2)) < 1e-12);
  assert.equal(screensOf({ result: "reached", steps: [] }), null, "画面のハッシュがない古い記録は数えない");
});

test("並べ表の lostness: 届いた回だけ、目的ごとの最良の道を R にして平均と幅を出す", () => {
  const results = [
    walk("jev", "g1", 1, "reached", "A", ["B", "C"]),
    walk("random", "g1", 1, "reached", "A", ["D", "A", "B", "B", "C"]),
    walk("random", "g1", 2, "limit", "A", ["D", "D"]),
  ];
  const rows = compareTable(results).split("\n");
  const expected = Math.sqrt((4 / 6 - 1) ** 2 + (3 / 4 - 1) ** 2).toFixed(2);
  assert.ok(rows.includes("| g1 | Jev | 1/1 | 2.0 | 0.00（0.00〜0.00） | 0.0 | 0.0 |  |"));
  assert.ok(rows.includes(`| g1 | でたらめ | 1/2 | 5.0 | ${expected}（${expected}〜${expected}） | 0.0 | — |  |`), rows.join("\n"));
});

test("compareTable: 寄り道つきが寄り道なしより届かないと、読み方に書く", () => {
  const run = (driver, result) => ({ driver, goal: "g1", run: 1, result, steps: [{ outcome: "ok", changed: true, actions: 3, asked: [] }] });
  const table = compareTable([run("jev", "reached"), run("chaos", "stuck")]);
  assert.match(table, /\| g1 \| 寄り道つき Jev \| 0\/1 \|/);
  assert.match(table, /g1: 寄り道つきのほうが届かない（Jev 100%、寄り道つき 0%）/);
});

test("道具の誤りの回は、1 行で書き、届いた割合に数えない", () => {
  const broken = { driver: "chaos", goal: "g1", run: 2, result: "tool-error", error: "Timeout", steps: [], findings: [] };
  const ok = { driver: "chaos", goal: "g1", run: 1, result: "reached", steps: [{ outcome: "ok", changed: true, actions: 3, asked: [] }] };
  assert.equal(summaryLine(broken), "寄り道つき Jev g1 run2: 道具の誤りで止まった。Timeout");
  assert.match(tally([ok, broken]), /道具の誤り（数えない）: 1（寄り道つき Jev:g1#2）/);
  assert.match(compareTable([ok, broken]), /\| g1 \| 寄り道つき Jev \| 1\/1 \| .* \| 1 \|$/m);
});

test("迷った手の一覧: 上位 2 つの差が 0.1 未満の問いを並べ、候補の文がなければ番号で書く", () => {
  const close = {
    driver: "jev",
    goal: "g2",
    run: 1,
    result: "failed",
    steps: [
      { step: 1, outcome: "ok", changed: true, actions: 5, asked: [{ question: "operation", choice: "tap", top: [{ key: "tap", p: 0.8 }, { key: "type", p: 0.1 }] }] },
      {
        step: 2,
        outcome: "ok",
        changed: true,
        actions: 5,
        asked: [
          { question: "operation", choice: "tap", top: [{ key: "tap", p: 0.47 }, { key: "failed", p: 0.46 }] },
          { question: "target", choice: "e40", top: [{ key: "none", p: 0.35, text: "No offered target fits the goal." }, { key: "e40", p: 0.34, text: '[e40] button "試験菜"' }] },
        ],
      },
    ],
  };
  assert.equal(
    closeCalls([close, RESULTS[2]]),
    ['迷った手（上位 2 つの差 0.1 未満）: 2', "- g2#1 手 2 操作: tap 0.47 / failed 0.46（選んだのは tap）", '- g2#1 手 2 対象: No offered target fits the goal. 0.35 / [e40] button "試験菜" 0.34（選んだのは e40）'].join("\n")
  );
  assert.match(summaryLine(close), /迷った手（上位 2 つの差 0\.1 未満） 1$/);
  assert.equal(closeCalls([RESULTS[2]]), "迷った手（上位 2 つの差 0.1 未満）: 0");
});

test("アプリが知らせた失敗: Jev が failed と答えた回の、直前の手と画面の文を並べる", () => {
  const failed = {
    driver: "jev",
    goal: "g3",
    run: 2,
    result: "failed",
    steps: [
      { step: 1, act: { op: "tap" }, chosen: 'tap [e17] button "保存する"', outcome: "ok", asked: [] },
      { step: 2, chosen: "failed", outcome: "failed", asked: [], state: { screen: { statuses: [], text: "保存できませんでした。\n画面を戻します。" } } },
    ],
  };
  assert.equal(
    failedReport([failed, RESULTS[0], { ...failed, driver: "random" }]),
    'アプリが知らせた失敗（Jev が failed と答えた回。人が確かめてから issue にする）: 1\n- g3#2 2 手目: 直前の手 tap [e17] button "保存する"。画面: 保存できませんでした。 画面を戻します。'
  );
  assert.equal(failedReport(RESULTS), null);
});
