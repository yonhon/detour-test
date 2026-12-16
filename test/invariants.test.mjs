import assert from "node:assert/strict";
import { test } from "node:test";
import { breakReport, breakTally, cancelFindings, diffSnapshots, failureLines, isExternal, reloadFindings, sameInput, stackOf, treeDiff, undoFindings, watchFailures, watchPage } from "../src/invariants.mjs";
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

test("undoFindings: 戻しても変わらないのは記録だけ（undo-none）、違うものになるのは壊れ", () => {
  const change = { label: "口座を足す", before: base, after: added };
  assert.deepEqual(undoFindings(change, added, added).map((f) => f.kind), ["undo-none"]);
  const wrong = { accounts: [base.accounts[0]] };
  assert.deepEqual(undoFindings(change, wrong, base).map((f) => f.kind), ["undo-wrong", "redo-wrong"]);
  assert.deepEqual(undoFindings(change, base, base).map((f) => f.kind), ["redo-wrong"]);
});

test("reloadFindings・cancelFindings: データの違いは壊れ、画面の違いは記録だけの種類にする", () => {
  const before = { data: base, hash: "h1", path: "/budget" };
  assert.deepEqual(reloadFindings(before, { data: base, hash: "h1", path: "/budget" }), []);
  assert.deepEqual(reloadFindings(before, { data: added, hash: "h2", path: "/budget" }).map((f) => f.kind), ["reload-data", "reload-screen"]);
  assert.deepEqual(cancelFindings(before, { data: added, hash: "h1" }, "x").map((f) => f.kind), ["cancel-data"]);
  assert.deepEqual(cancelFindings(before, { data: base, hash: "h2" }, "x").map((f) => f.kind), ["cancel-screen"]);
});

test("breakTally・breakReport: 壊れと記録だけを分ける", () => {
  const results = [
    { goal: "g1", driver: "chaos", run: 1, findings: [{ step: 3, kind: "reload-data", detail: "読み直すとデータが変わった\naccounts: -1 +1" }, { step: 4, kind: "undo-none", detail: "元に戻しても変わらない" }] },
    { goal: "g2", driver: "random", run: 2, findings: [] },
  ];
  assert.equal(breakTally(results), "壊れ: reload-data 1\n記録だけ: undo-none 1");
  assert.equal(breakReport(results), "- g1 chaos 1 回目 3 手目 reload-data: 読み直すとデータが変わった\n    accounts: -1 +1");
  assert.equal(breakReport([results[1]]), "壊れの指摘なし");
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
  assert.equal(breakTally(results), "壊れ: なし\n記録だけ: console 3\n  console 2 回: 403\n  console 1 回: warn");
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
