// 結果のまとめ（1 回ごとの行、分け方、動かし手の並べ表）のテスト。結果は手で書いたもの
import assert from "node:assert/strict";
import { test } from "./test-api.mjs";
import { closeCalls, compareTable, failedReport, lostness, milestoneTable, screensOf, shortestScreens, summaryLine, tally } from "../src/report.mjs";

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
  assert.equal(table.split("\n").at(-2), "", "表と読み方のあいだは空の行");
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

// ここから下は、Mutation testing（mutation/）で、テストが気づかなかった数え方の誤りをふさぐテスト（2026-12-17）

test("1 回ごとの行: 寄り道つきは、寄り道の数と、異常と記録だけの数を出す。迷いの印は境目も確かめる", () => {
  const r = {
    driver: "chaos",
    goal: "g1",
    run: 1,
    result: "stuck",
    steps: [
      // 0.4 ちょうどは確率 0.4 未満に数えない
      { outcome: "ok", changed: true, actions: 4, asked: [{ top: [{ p: 0.4 }] }] },
      // 問いの 1 つだけが 0.4 未満・差 0.1 未満でも、その手を数える
      { outcome: "false-done", changed: false, actions: 9, asked: [{ top: [{ p: 0.95 }] }, { top: [{ p: 0.3 }, { p: 0.25 }] }] },
      { outcome: "none", changed: false, actions: 6, asked: [{ top: [{ p: 0.9 }] }], detour: true },
      // 差 0.1 ちょうど（0.2 と 0.1）は迷った手に数えない（0.4 以上の確率では、差がちょうど 0.1 の組を作れない）
      { outcome: "failed: x", changed: false, actions: 5, asked: [{ top: [{ p: 0.2 }, { p: 0.1 }] }] },
    ],
    findings: [{ kind: "exception" }, { kind: "reload-data" }, { kind: "console" }],
  };
  assert.equal(
    summaryLine(r),
    "寄り道つき Jev g1 run1: stuck、4 手、手の候補 4〜9 個、画面の変わらない手 3、できなかった手 1、合う対象なし 1、届く前の done 1、確率 0.4 未満の問いを含む手 2、迷った手（上位 2 つの差 0.1 未満） 1、寄り道 1、異常 2、記録だけ 1"
  );
  assert.ok(!summaryLine({ ...r, driver: "jev" }).includes("寄り道"), "寄り道つきでなければ、寄り道の数を出さない");
  const jevTrouble = { ...r, steps: [{ outcome: "jev:busy", changed: false, actions: 4, asked: [] }], findings: undefined };
  assert.match(summaryLine(jevTrouble), /できなかった手 0/, "Jev の都合の手は、できなかった手に数えない");
});

test("分け方: 5 つの分け方の行を、この順で出す。知らない動かし手は名前のまま", () => {
  const one = (driver, result) => ({ driver, goal: "g1", run: 1, result, steps: [] });
  assert.equal(
    tally([one("jev", "failed"), one("fuzz", "tool-error"), one("jev", "jev:busy"), one("random", "limit")]),
    ["届いた: 0", "迷い（行き詰まり、上限、blocked）: 1（でたらめ:g1#1）", "アプリの失敗の申告（failed）: 1（Jev:g1#1）", "Jev の都合（迷いに数えない）: 1（Jev:g1#1(busy)）", "道具の誤り（数えない）: 1（fuzz:g1#1）"].join("\n")
  );
});

test("目的ごとの R: 同じ目的の、届いた回だけから取る", () => {
  const results = [
    walk("jev", "g1", 1, "reached", "A", ["B", "C"]),
    walk("jev", "g1", 2, "stuck", "A", ["A"]),
    walk("jev", "g2", 1, "reached", "A", ["A"]),
  ];
  assert.equal(shortestScreens(results, "g1"), 3);
  assert.equal(shortestScreens(results, "g3"), null);
});

test("並べ表: 見出しの 2 行と、読み方のない表は、表の行だけを出す", () => {
  const ok = { driver: "jev", goal: "g1", run: 1, result: "reached", steps: [{ outcome: "ok", changed: true, actions: 3, asked: [] }] };
  assert.equal(
    compareTable([ok]),
    ["| 目的 | 動かし手 | 届いた | 届いた回の手数 | lostness（届いた回） | 画面の変わらない手（1 回あたり） | 合う対象なし（1 回あたり） | 数えない回 |", "|---|---|---|---|---|---|---|---|", "| g1 | Jev | 1/1 | 1.0 | — | 0.0 | 0.0 |  |"].join("\n")
  );
});

test("並べ表: その目的を流していない動かし手の行は出さない", () => {
  const rows = compareTable([run("jev", "g1", 1, "reached", [step("ok", true)]), run("random", "g2", 1, "limit", [step("ok", true)])]).split("\n");
  assert.equal(rows.filter((row) => row.startsWith("| g1 ")).length, 1);
  assert.equal(rows.filter((row) => row.startsWith("| g2 ")).length, 1);
});

test("並べ表の lostness の幅: いちばん小さい値から大きい値へ", () => {
  const results = [
    walk("jev", "g1", 1, "reached", "A", ["B", "C"]),
    walk("jev", "g1", 2, "reached", "A", ["D", "A", "B", "B", "C"]),
  ];
  const high = Math.sqrt((4 / 6 - 1) ** 2 + (3 / 4 - 1) ** 2);
  assert.ok(compareTable(results).includes(`| g1 | Jev | 2/2 | 3.5 | ${(high / 2).toFixed(2)}（0.00〜${high.toFixed(2)}） |`));
});

test("並べ表の読み方: 比べる相手のない目的、数えない回だけの目的には書かない", () => {
  const notes = (results) => compareTable(results).split("\n\n")[1] ?? "";
  // Jev だけ（届かない）、でたらめだけ（届く）
  assert.equal(notes([run("jev", "g1", 1, "stuck", [step("ok", false)]), run("random", "g2", 1, "reached", [step("ok", true)])]), "");
  // Jev が Jev の都合でしか止まっていない
  assert.equal(notes([run("jev", "g1", 1, "jev:busy", [{ outcome: "jev:busy", actions: 1, asked: [], error: "x" }]), run("random", "g1", 1, "limit", [step("ok", true)])]), "");
  // 寄り道つきだけ、寄り道つきが同じだけ届く、寄り道つきのほうが届く
  assert.equal(notes([run("chaos", "g1", 1, "stuck", [step("ok", true)])]), "");
  assert.equal(notes([run("jev", "g1", 1, "reached", [step("ok", true)]), run("chaos", "g1", 1, "reached", [step("ok", true)])]), "");
  assert.equal(notes([run("jev", "g1", 1, "stuck", [step("ok", true)]), run("chaos", "g1", 1, "reached", [step("ok", true)])]), "");
  // 寄り道つきの回が Jev の都合でしか止まっていない（届いた割合を出せない）
  assert.equal(notes([run("jev", "g1", 1, "reached", [step("ok", true)]), run("chaos", "g1", 1, "jev:busy", [{ outcome: "jev:busy", actions: 1, asked: [], error: "x" }])]), "");
});

test("迷った手の一覧: でたらめの回と、問いのない手は見ない", () => {
  const close = { asked: [{ question: "operation", choice: "tap", top: [{ key: "tap", p: 0.5 }, { key: "type", p: 0.45 }] }] };
  const results = [
    { driver: "random", goal: "g1", run: 1, steps: [{ step: 1, ...close }] },
    { driver: "jev", goal: "g1", run: 2, steps: [{ step: 1 }, { step: 2, ...close }] },
  ];
  assert.equal(closeCalls(results), "迷った手（上位 2 つの差 0.1 未満）: 1\n- g1#2 手 2 操作: tap 0.5 / type 0.45（選んだのは tap）");
});

test("アプリが知らせた失敗: 知らせの文を先に並べ、200 文字で切る。直前の手と画面がなければ、そう書く", () => {
  const failed = (steps) => ({ driver: "jev", goal: "g1", run: 1, result: "failed", steps });
  const long = "あ".repeat(250);
  assert.equal(
    failedReport([failed([{ step: 3, outcome: "failed", asked: [], state: { screen: { statuses: ["保存できませんでした"], text: long } } }])]).split("\n")[1],
    `- g1#1 3 手目: 直前の手 なし。画面: ${`保存できませんでした ${long}`.slice(0, 200)}…`
  );
  const exact = "い".repeat(200);
  assert.ok(failedReport([failed([{ step: 1, outcome: "failed", asked: [], state: { screen: { text: exact } } }])]).endsWith(`画面: ${exact}`), "200 文字ちょうどは切らない");
  assert.equal(failedReport([failed([])]).split("\n")[1], "- g1#1 ? 手目: 直前の手 なし。画面: （読めない）");
  assert.equal(failedReport([failed([{ step: 2, outcome: "failed", asked: [] }])]).split("\n")[1], "- g1#1 2 手目: 直前の手 なし。画面: （読めない）");
  assert.ok(failedReport([failed([{ step: 1, outcome: "failed", asked: [], state: { screen: { text: "  保存\n\nできません  でした " } } }])]).endsWith("画面: 保存 できません でした"), "空白はまとめて 1 つにし、前後を落とす");
});

test("目印の表: 満たした手が 0 でも満たしたと数え、数えない回と目印のない回は入れない。判定の誤りは 1 度だけ書く", () => {
  const marks = (passed, best) => ({ passed, best, total: 2 });
  const results = [
    { driver: "jev", goal: "g1", run: 1, result: "reached", milestones: marks([{ name: "窓", step: 0 }, { name: "保存", step: 4 }], 2) },
    { driver: "jev", goal: "g1", run: 2, result: "stuck", milestones: marks([{ name: "窓", step: 2 }, { name: "保存", step: null, error: "boom" }], 1) },
    { driver: "jev", goal: "g1", run: 3, result: "stuck", milestones: marks([{ name: "窓", step: undefined }, { name: "保存", step: null, error: "boom" }], 0) },
    { driver: "jev", goal: "g1", run: 4, result: "jev:busy", milestones: marks([{ name: "窓", step: 1 }, { name: "保存", step: 1 }], 2) },
    { driver: "random", goal: "g1", run: 1, result: "limit" },
    // 目印の数が少ない回（目印を足す前の記録）は、ない目印を満たしていないと数える
    { driver: "random", goal: "g1", run: 2, result: "limit", milestones: marks([{ name: "窓", step: 1 }, { name: "保存", step: null }], 1) },
    { driver: "random", goal: "g1", run: 3, result: "limit", milestones: marks([{ name: "窓", step: 1 }], 1) },
    { driver: "jev", goal: "g2", run: 1, result: "reached", milestones: marks([{ name: "窓", step: 1 }, { name: "保存", step: 2 }], 2) },
  ];
  assert.equal(
    milestoneTable(results),
    [
      "途中の目印（1 度でも満たした回 / 回数。同時に満たした数は、回ごとのいちばん多い所の平均）",
      "",
      "| 目的 | 動かし手 | 目印 | 同時に満たした数 |",
      "|---|---|---|---|",
      "| g1 | Jev | 窓 2/3、保存 1/3 | 1.0 / 2 |",
      "| g1 | でたらめ | 窓 2/2、保存 0/2 | 1.0 / 2 |",
      "| g2 | Jev | 窓 1/1、保存 1/1 | 2.0 / 2 |",
      "",
      "目印の判定が動かなかった所（満たしていないと数えた）:",
      "- g1 保存: boom",
    ].join("\n")
  );
  assert.equal(milestoneTable([results[3], results[4]]), null);
  assert.ok(milestoneTable([results[0]]).endsWith("| g1 | Jev | 窓 1/1、保存 1/1 | 2.0 / 2 |"), "判定の誤りがなければ、その見出しを出さない");
});
