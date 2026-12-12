// 読み上げの木を、要素の表・画面の文・通知に分けられるかのテスト。木は Playwright の ariaSnapshot の形を手で書いたもの
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseLine, parseTree, screenHash } from "../src/screen.mjs";

const TREE = [
  '- heading "Budget" [level=1]',
  "- alert:",
  '  - button "Close":',
  "    - img",
  "  - text: Welcome! Take a short tour.",
  '- link "Accounts":',
  "  - /url: /accounts",
  '- button "Add group" [disabled]',
  '- button "Gift menu" [expanded]',
  "- button:",
  "  - img",
  '- textbox "Payee": Farm stand',
  '- checkbox "Cleared" [checked]',
  "- text: Food 47.06",
  '- text: "Note: 2 left"',
  '- button "Say \\"hi\\""',
  '- img "Logo"',
  '- status: Saved',
  "- status",
].join("\n");

test("1 行を、役割・名前・属性・文に分ける", () => {
  assert.deepEqual(parseLine('  - button "Gift menu" [expanded] [level=2]: x'), {
    depth: 1,
    role: "button",
    name: "Gift menu",
    attrs: { expanded: true, level: "2" },
    text: "x",
  });
  assert.deepEqual(parseLine("    - /url: /accounts"), { depth: 2, prop: "url", value: "/accounts" });
  assert.equal(parseLine('- button "Say \\"hi\\""').name, 'Say "hi"');
  assert.equal(parseLine('- text: "Note: 2 left"').text, "Note: 2 left");
  assert.equal(parseLine("not a line"), null);
});

test("要素の表: 操作できる部品だけ、状態と、役割ごとの順番を付ける", () => {
  const { elements } = parseTree(TREE);
  assert.deepEqual(
    elements.map((e) => [e.index, e.role, e.name, e.nth]),
    [
      ["e1", "button", "Close", 0],
      ["e2", "link", "Accounts", 0],
      ["e3", "button", "Add group", 1],
      ["e4", "button", "Gift menu", 2],
      ["e5", "button", "", 3],
      ["e6", "textbox", "Payee", 0],
      ["e7", "checkbox", "Cleared", 0],
      ["e8", "button", 'Say "hi"', 4],
    ]
  );
  const byName = Object.fromEntries(elements.map((e) => [e.index, e]));
  assert.equal(byName.e2.url, "/accounts");
  assert.equal(byName.e3.disabled, true, "押せない部品も表に出す（見えているのに押せない、を Jev が知れるように）");
  assert.deepEqual(byName.e3.operations, []);
  assert.equal(byName.e4.expanded, true);
  assert.equal(byName.e6.value, "Farm stand");
  assert.deepEqual(byName.e6.operations, ["tap", "type", "submit"]);
  assert.equal(byName.e7.checked, true);
});

test("画面の文と通知: 操作できない文は全部、通知は中の文をつないで", () => {
  const { pageText, statuses } = parseTree(TREE);
  assert.deepEqual(pageText.split("\n"), ["Budget", "Welcome! Take a short tour.", "Food 47.06", "Note: 2 left", "[image] Logo", "Saved"]);
  assert.deepEqual(statuses, ["alert: Close Welcome! Take a short tour.", "status: Saved"], "中身のない status は入れない");
});

test("画面の文は 6000 字で切る", () => {
  const long = Array.from({ length: 400 }, (_, i) => `- text: line ${i} ${"x".repeat(20)}`).join("\n");
  const { pageText } = parseTree(long);
  assert.equal(pageText.length, 6001);
  assert.ok(pageText.endsWith("…"));
});

test("画面のハッシュは、パスか木が変われば変わる", () => {
  assert.equal(screenHash("/budget", TREE), screenHash("/budget", TREE));
  assert.notEqual(screenHash("/budget", TREE), screenHash("/accounts", TREE));
  assert.notEqual(screenHash("/budget", TREE), screenHash("/budget", `${TREE}\n- text: more`));
});
