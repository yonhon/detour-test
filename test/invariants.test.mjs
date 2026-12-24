import assert from "node:assert/strict";
import { test } from "./test-api.mjs";
import { breakReport, breakTally, cancelFindings, changeTracker, diffSnapshots, failureLines, isExternal, reloadFindings, sameInput, stackOf, treeDiff, undoFindings, watchFailures, watchPage } from "../src/invariants.mjs";
import { screenRead } from "../src/screen.mjs";

const base = { accounts: [{ id: "a", name: "Cash" }, { id: "b", name: "Bank" }] };
const added = { accounts: [...base.accounts, { id: "c", name: "Trial Wallet" }] };

test("stackOf: 既定は上 3 段。depth で深く取り、出どころは除く", () => {
  const frames = Array.from({ length: 15 }, (_, i) => `    at f${i} (http://127.0.0.1:5000/app/a.js:${i + 1}:7)`);
  const stack = ["RangeError: Invalid time value", "    at Date.toISOString (<anonymous>)", ...frames].join("\n");
  assert.equal(stackOf(stack), "Date.toISOString (<anonymous>) ← f0 app/a.js:1 ← f1 app/a.js:2");
  const deep = stackOf(stack, 12).split(" ← ");
  assert.equal(deep.length, 12);
  assert.equal(deep.at(-1), "f10 app/a.js:11");
});

test("diffSnapshots: 行の並びとキーの順は比べない", () => {
  assert.equal(diffSnapshots(base, { accounts: [{ name: "Bank", id: "b" }, { id: "a", name: "Cash" }] }), null);
});

test("diffSnapshots: 表ごとに、消えた行と足された行を数える", () => {
  assert.match(diffSnapshots(base, added), /^accounts: -0 \+1 例 \{"id":"c","name":"Trial Wallet"\}$/);
  const renamed = diffSnapshots(base, { accounts: [{ id: "a", name: "Cash" }, { id: "b", name: "Bank 2" }] });
  assert.match(renamed, /accounts: -1 例 .*"Bank".* \+1 例 .*"Bank 2"/);
  assert.match(diffSnapshots(base, { ...base, payees: [{ id: "p" }] }), /^payees: -0 \+1/);
});

test("undoFindings: 戻して前、やり直して後なら指摘なし", () => {
  assert.deepEqual(undoFindings({ label: "x", before: base, after: added }, base, added), []);
});

test("undoFindings: 戻しても変わらないのは記録だけ（undo-none）、違うものになるのは異常", () => {
  const change = { label: "口座を足す", before: base, after: added };
  assert.deepEqual(undoFindings(change, added, added).map((f) => f.kind), ["undo-none"]);
  const wrong = { accounts: [base.accounts[0]] };
  assert.deepEqual(undoFindings(change, wrong, base).map((f) => f.kind), ["undo-wrong", "redo-wrong"]);
  assert.deepEqual(undoFindings(change, base, base).map((f) => f.kind), ["redo-wrong"]);
});

const rows = (...ids) => ({ beds: ids.map((id) => ({ id })) });

test("changeTracker: データが変わった手だけを、直前の変更にする", () => {
  const changes = changeTracker(rows());
  assert.equal(changes.last, null);
  changes.record("足す", rows("a"));
  assert.deepEqual(changes.last, { label: "足す", before: rows(), after: rows("a") });
  changes.record("見るだけ", rows("a"));
  assert.equal(changes.last.label, "足す");
  changes.record("もう 1 つ足す", rows("a", "b"));
  assert.deepEqual(changes.last, { label: "もう 1 つ足す", before: rows("a"), after: rows("a", "b") });
  assert.deepEqual(changes.data, rows("a", "b"));
  changes.forget();
  assert.equal(changes.last, null);
  assert.deepEqual(changes.data, rows("a", "b"));
});

test("changeTracker: 元に戻す・やり直すを続けて押して、前に見たデータに戻った変更は、直前の変更にしない", () => {
  const changes = changeTracker(rows());
  changes.record("足す", rows("a"));
  changes.record("足す", rows("a", "b"));
  // 保存が遅れて、次の手の変更に数えられても同じ（部品の名前では見分けない）
  changes.record("計画", rows("a"));
  assert.equal(changes.last, null);
  changes.record("元に戻す", rows());
  assert.equal(changes.last, null, "2 回目は、始めのデータに戻る");
  changes.record("やり直す", rows("a"));
  changes.record("やり直す", rows("b", "a"));
  assert.equal(changes.last, null, "行の並びの違いは比べない");
  changes.record("足す", rows("a", "b", "c"));
  assert.deepEqual(changes.last, { label: "足す", before: rows("b", "a"), after: rows("a", "b", "c") }, "次の新しい変更から、また比べる");
});

test("changeTracker: sync は直前の変更を替えず、そのデータも見たものに数える", () => {
  const changes = changeTracker(rows());
  changes.record("足す", rows("a"));
  changes.sync(rows("x"));
  assert.equal(changes.last.label, "足す");
  assert.deepEqual(changes.data, rows("x"));
  changes.record("足す", rows("x", "y"));
  changes.record("元に戻す", rows("x"));
  assert.equal(changes.last, null);
});

test("changeTracker: 写しが取れない（null）手は、変更に数えない", () => {
  const changes = changeTracker(null);
  changes.record("足す", rows("a"));
  assert.equal(changes.last, null);
  changes.record("足す", rows("a", "b"));
  assert.equal(changes.last.label, "足す");
  changes.record("読めない", null);
  assert.equal(changes.last.label, "足す");
  assert.equal(changes.data, null);
  changes.record("消す", rows());
  assert.deepEqual(changes.last.after, rows("a", "b"));
});

test("changeTracker: 読めなかった写しを、空のデータを見たことにはしない", () => {
  const changes = changeTracker(null);
  changes.record("読めた", rows("a"));
  changes.record("空にする", rows());
  assert.equal(changes.last.label, "空にする");
});

test("changeTracker: 行のない表は、表がないのと同じデータとみる", () => {
  const changes = changeTracker({});
  changes.record("足す", rows("a"));
  changes.record("元に戻す", rows());
  assert.equal(changes.last, null);
});

test("changeTracker: 表の並びの違いは比べない", () => {
  const [beds, crops] = [[{ id: "a" }], [{ id: "b" }]];
  const changes = changeTracker({ beds, crops });
  changes.record("消す", { beds });
  changes.record("元に戻す", { crops, beds });
  assert.equal(changes.last, null);
});

test("undoFindings: 直前の変更がなければ比べない", () => {
  assert.deepEqual(undoFindings(null, base, added), []);
});

test("reloadFindings・cancelFindings: データの違いは異常、画面の違いは記録だけの種類にする", () => {
  const before = { data: base, hash: "h1", path: "/budget" };
  assert.deepEqual(reloadFindings(before, { data: base, hash: "h1", path: "/budget" }), []);
  assert.deepEqual(reloadFindings(before, { data: added, hash: "h2", path: "/budget" }).map((f) => f.kind), ["reload-data", "reload-screen"]);
  assert.deepEqual(cancelFindings(before, { data: added, hash: "h1" }, "x").map((f) => f.kind), ["cancel-data"]);
  assert.deepEqual(cancelFindings(before, { data: base, hash: "h2" }, "x").map((f) => f.kind), ["cancel-screen"]);
});

test("breakTally・breakReport: 異常と記録だけを分ける", () => {
  const results = [
    { goal: "g1", driver: "chaos", run: 1, findings: [{ step: 3, kind: "reload-data", detail: "読み直すとデータが変わった\naccounts: -1 +1" }, { step: 4, kind: "undo-none", detail: "元に戻しても変わらない" }] },
    { goal: "g2", driver: "random", run: 2, findings: [] },
  ];
  assert.equal(breakTally(results), "異常: reload-data 1\n記録だけ: undo-none 1");
  assert.equal(breakReport(results), "- g1 chaos 1 回目 3 手目 reload-data: 読み直すとデータが変わった\n    accounts: -1 +1");
  assert.equal(breakReport([results[1]]), "異常の指摘なし");
});

test("treeDiff: 前だけ・後だけの行を、数えて重ねて出す", () => {
  assert.equal(treeDiff("- a\n- b\n- b", "- a\n- b\n- c"), "- - b\n+ - c");
  assert.equal(treeDiff("- a", "- a"), "");
  assert.match(treeDiff("", "- 1\n- 2\n- 3\n- 4\n- 5", 3), /\+ …ほか 2 行$/);
});

test("写しが取れない（null）ときは、データを比べない", () => {
  assert.deepEqual(reloadFindings({ data: null, hash: "h" }, { data: base, hash: "h" }), []);
  assert.deepEqual(undoFindings({ label: "x", before: base, after: added }, null, null), []);
});

test("breakTally: コンソールのエラーは、文ごとにまとめて多い順に出す", () => {
  const results = [{ findings: [{ kind: "console", detail: "403" }, { kind: "console", detail: "warn" }, { kind: "console", detail: "403" }] }];
  assert.equal(breakTally(results), "異常: なし\n記録だけ: console 3\n  console 2 回: 403\n  console 1 回: warn");
});

test("isExternal は、ページと別のサーバーの出どころだけ", () => {
  assert.equal(isExternal("https://api.github.com/repos/x/releases/latest", "http://localhost:3001/budget"), true);
  assert.equal(isExternal("http://localhost:3001/@vite/client", "http://localhost:3001/budget"), false);
  assert.equal(isExternal(undefined, "http://localhost:3001/budget"), false);
  assert.equal(isExternal("chrome-extension://abc/x.js", "http://localhost:3001/"), false);
});

test("入れた値と欄の値: 書き方の違いは同じとみて、ほかの値に変わったら違うとみる", () => {
  assert.equal(sameInput("2", "2"), true);
  assert.equal(sameInput("2", "2.0"), true);
  assert.equal(sameInput("1000", "1,000"), true);
  assert.equal(sameInput("12.5", "$12.50"), true);
  assert.equal(sameInput(" Farm  stand ", "farm stand"), true);
  assert.equal(sameInput("Chee", "Cheese"), true);
  // Grocy の形: 2 を入れたのに、品目の読み込みが返ってきて 1 に戻した
  assert.equal(sameInput("2", "1"), false);
  assert.equal(sameInput("2", "25"), false);
  assert.equal(sameInput("2", ""), false);
  assert.equal(sameInput("Farm", "Food"), false);
});

test("failureLines: 失敗を知らせる文に合う行を、字下げと先頭の「- 」を除いて返す", () => {
  const tree = '- dialog:\n  - paragraph: "保存できませんでした。画面を戻します。"\n  - button "OK"\n- text: 保存しました';
  assert.deepEqual(failureLines(tree, /できませんでした/), ['paragraph: "保存できませんでした。画面を戻します。"']);
  assert.deepEqual(failureLines("", /できませんでした/), []);
});

test("watchFailures: 新しく出た失敗の文だけを app-error にする。窓の中だけを読んだときは、後ろの文を忘れない", () => {
  const page = { on() {} };
  const watcher = watchPage(page);
  watchFailures(page, /失敗しました/);
  const kinds = () => watcher.drain().map((f) => `${f.kind} ${f.detail}`);
  screenRead(page, "- text: 開きました", false);
  assert.deepEqual(kinds(), []);
  screenRead(page, "- text: 保存に失敗しました", false);
  assert.deepEqual(kinds(), ["app-error text: 保存に失敗しました"]);
  screenRead(page, "- text: 保存に失敗しました", false);
  assert.deepEqual(kinds(), []);
  // 窓を開いて窓の中だけを読み、閉じてまた後ろの文が見えても、数え直さない
  screenRead(page, '- dialog "設定"', true);
  screenRead(page, "- text: 保存に失敗しました", false);
  assert.deepEqual(kinds(), []);
  // 窓のない画面で消えたら忘れ、また出たら数える
  screenRead(page, "- text: 保存しました", false);
  screenRead(page, "- text: 保存に失敗しました", false);
  assert.deepEqual(kinds(), ["app-error text: 保存に失敗しました"]);
});

test("watchFailures: 文の決まりがないアプリでは何もしない", () => {
  const page = { on() {} };
  const watcher = watchPage(page);
  watchFailures(page, undefined);
  screenRead(page, "- text: 保存に失敗しました", false);
  assert.deepEqual(watcher.drain(), []);
});

test("diffSnapshots: 表は名前の順、例は並べた最初の行を 160 文字まで。前になかった表も数える", () => {
  const long = { id: "y", note: "n".repeat(200) };
  const got = diffSnapshots({ z: [{ id: "2" }, { id: "1" }], a: [{ id: "x" }] }, { a: [long], m: [{ id: "m" }] });
  assert.equal(
    got,
    [`a: -1 例 {"id":"x"} +1 例 ${JSON.stringify(long).slice(0, 160)}`, 'm: -0 +1 例 {"id":"m"}', 'z: -2 例 {"id":"1"} +0'].join("\n")
  );
});

test("treeDiff: 字下げを外し、上限ちょうどは「ほか」を出さず、長い行は 120 文字まで", () => {
  assert.equal(treeDiff(), "");
  assert.equal(treeDiff("  - a", "  - b"), "- - a\n+ - b");
  assert.equal(treeDiff("x", "- 1\n- 2\n- 3", 3), "- x\n+ - 1\n+ - 2\n+ - 3");
  assert.equal(treeDiff("x", "- 1\n- 2\n- 3\n- 4", 3), "- x\n+ - 1\n+ - 2\n+ - 3\n+ …ほか 1 行");
  assert.equal(treeDiff("x", "y".repeat(130)), `- x\n+ ${"y".repeat(120)}`);
});

test("写しが取れないとき（null か undefined）は、データを比べない", () => {
  const change = { label: "x", before: base, after: added };
  assert.deepEqual(undoFindings(change, null, added), []);
  assert.deepEqual(undoFindings(change, base, undefined), []);
  for (const [a, b] of [[undefined, base], [base, null], [base, undefined]]) {
    assert.deepEqual(reloadFindings({ data: a, hash: "h" }, { data: b, hash: "h" }), []);
    assert.deepEqual(cancelFindings({ data: a, hash: "h" }, { data: b, hash: "h" }, "x"), []);
  }
  assert.deepEqual(cancelFindings({ data: null, hash: "h" }, { data: base, hash: "h" }, "x"), []);
});

test("戻す・読み直し・キャンセルの指摘の文と、続く違い", () => {
  const change = { label: "x", before: base, after: added };
  const detail = (findings) => findings.map((f) => f.detail);
  assert.deepEqual(detail(undoFindings(change, added, added)), ["元に戻しても変わらない（x）"]);
  assert.deepEqual(detail(undoFindings(change, { accounts: [base.accounts[0]] }, base)), [
    '元に戻しても、変更の前と違う（x）\naccounts: -1 例 {"id":"b","name":"Bank"} +0',
    'やり直しても、変更の後と違う（x）\naccounts: -1 例 {"id":"c","name":"Trial Wallet"} +0',
  ]);
  const before = { data: base, hash: "h1", path: "/a", tree: "- a" };
  const after = { data: added, hash: "h2", path: "/b", tree: "- b" };
  const addedRow = 'accounts: -0 +1 例 {"id":"c","name":"Trial Wallet"}';
  assert.deepEqual(detail(reloadFindings(before, after)), [`読み直すとデータが変わった\n${addedRow}`, "読み直すと画面が変わった（/a → /b）\n- - a\n+ - b"]);
  assert.deepEqual(detail(cancelFindings(before, after, "x")), [`窓をキャンセルしたのにデータが変わった（x）\n${addedRow}`, "窓をキャンセルしても、開く前の画面に戻らない（x）\n- - a\n+ - b"]);
});

test("breakTally: コンソールの文は、多い順に 5 つ（同じ数は先に出た順）。指摘のない回も読める", () => {
  const details = ["m1", "m2", "m2", "m2", "m3", "m3", "m4", "m5", "m6", "m7"];
  const results = [{}, { findings: details.map((detail) => ({ kind: "console", detail })) }];
  assert.equal(
    breakTally(results),
    ["異常: なし", "記録だけ: console 10", "  console 3 回: m2", "  console 2 回: m3", "  console 1 回: m1", "  console 1 回: m4", "  console 1 回: m5"].join("\n")
  );
});

test("stackOf: 名前のない段、列が 2 桁の段、行と列は最後の 2 つの数。拡張機能の出どころは残し、エラー文の at は段にしない", () => {
  assert.equal(stackOf(undefined), "");
  const stack = "TypeError: failed at boot\n    at f (http://localhost:5173/src/a.js:10:25)\n    at x.js:3:4\n    at chrome-extension://abc/c.js:5:6";
  assert.equal(stackOf(stack), "f src/a.js:10 ← x.js:3 ← chrome-extension://abc/c.js:5");
  assert.equal(stackOf("Error\n    at g (y.js:1:2:3)"), "g y.js:1:2");
});

test("breakReport: 目的のない回は目的を書かず、出た場所を括弧で添える。指摘のない回も読める", () => {
  const results = [
    { goal: null, driver: "fuzz", run: 1 },
    { goal: null, driver: "fuzz", run: 2, findings: [{ kind: "exception", step: 4, detail: "boom\nline2", where: "f a.js:1" }] },
  ];
  assert.equal(breakReport(results), "- fuzz 2 回目 4 手目 exception: boom（f a.js:1）\n    line2");
});
