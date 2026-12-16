// 画面の作りの確かめ（patterns/check.mjs）を、テストとして流す。直したページは通り続け、直さないと決めたページは同じ所で
// 止まり続けるかを見る（止まり方が変われば、道具の読み方が変わった印）。README.ja.md の「道具にできないこと」と docs/history.md の「画面の作りの確かめの結果」。
// Chrome を起動するので、playwright-core か Chrome が見つからなければ飛ばす
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { launch } from "../src/browser.mjs";
import { checkPatterns } from "../patterns/check.mjs";
import { PATTERNS } from "../patterns/pages.mjs";

// 直さないと決めたページと、その止まり方
const KEPT = {
  // アプリの読みにくさとして正しく見えている
  "shadow-closed": "見えない",
  contenteditable: "見えない",
  "hover-display": "見えない",
  // 道具に操作がない（スクロール、ファイルを選ぶ）
  "virtual-list": "見えない",
  "infinite-scroll": "見えない",
  file: "効かない",
};

let browser = null;
let skip = false;
before(async () => {
  try {
    browser = await launch();
  } catch (error) {
    skip = `ブラウザーを起動できない: ${error.message.split("\n")[0]}`;
  }
});
after(() => browser?.close());

test("画面の作りごとに、通るページは通り、直さないページは決めた所で止まる", { timeout: 240000 }, async (t) => {
  if (skip) {
    t.skip(skip);
    return;
  }
  const results = await checkPatterns(browser);
  const got = Object.fromEntries(results.map((r) => [r.id, r.verdict === "通った" ? "通った" : `${r.verdict}（${r.detail}）`]));
  const want = Object.fromEntries(PATTERNS.map((p) => [p.id, KEPT[p.id] ?? "通った"]));
  for (const id of Object.keys(want)) {
    if (want[id] !== "通った") got[id] = got[id].replace(/（.*$/s, "");
  }
  assert.deepEqual(got, want);
  // 通ったページで、異常の指摘が出ていない（取り違え）
  const wrong = results.filter((r) => r.verdict === "通った" && r.findings.some((f) => !/^(browser-dialog|new-tab):/.test(f)));
  assert.deepEqual(wrong.map((r) => `${r.id}: ${r.findings.join(" / ")}`), []);
});
