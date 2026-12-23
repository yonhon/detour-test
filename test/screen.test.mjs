// 読み上げの木を、要素の表・画面の文・通知に分けられるかのテスト。木は Playwright の ariaSnapshot の形を手で書いたもの
import assert from "node:assert/strict";
import { test } from "node:test";
import { applyHits, insertOptions, parseLine, parseTree, screenHash } from "../src/screen.mjs";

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
  assert.equal(byName.e1.checked, undefined, "チェックの付かない部品には書かない");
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

// 読み上げの木を順に返す偽のページ。waitForTimeout は時計を進めるだけ
function fakePage(trees) {
  let now = 0;
  const realNow = Date.now;
  return {
    install: () => (Date.now = () => now),
    restore: () => (Date.now = realNow),
    url: () => "http://app.test/budget",
    waitForTimeout: async (ms) => {
      now += ms;
    },
    locator: (selector) => ({
      count: async () => 0,
      ariaSnapshot: async () => {
        void selector;
        return trees.length > 1 ? trees.shift() : trees[0];
      },
    }),
  };
}

test("落ち着くまで待つ: 変わり続けるあいだは待ち、quiet のあいだ変わらなければ返す", async () => {
  const { settle } = await import("../src/screen.mjs");
  const page = fakePage(['- button "a"', '- button "a"\n- button "b"', '- button "a"\n- button "b"']);
  page.install();
  try {
    const screen = await settle(page, { quiet: 500, interval: 250, timeout: 5000 });
    assert.equal(screen.settled, true);
    assert.equal(screen.elements.length, 2, "増えたあとの画面を返す");
  } finally {
    page.restore();
  }
});

test("落ち着かなければ、timeout で settled: false を返す", async () => {
  const { settle } = await import("../src/screen.mjs");
  let i = 0;
  const page = fakePage(Array.from({ length: 100 }, () => `- text: tick ${i++}`));
  page.install();
  try {
    const screen = await settle(page, { quiet: 500, interval: 250, timeout: 2000 });
    assert.equal(screen.settled, false);
  } finally {
    page.restore();
  }
});

test("付いていないチェックボックスは checked: false と明示する", () => {
  const { elements } = parseTree(['- checkbox "Off budget"', '- radio "Monthly" [checked]', '- switch "Dark"', '- checkbox "Mixed" [checked=mixed]'].join("\n"));
  assert.deepEqual(
    elements.map((e) => [e.name, e.checked]),
    [
      ["Off budget", false],
      ["Monthly", true],
      ["Dark", false],
      ["Mixed", "mixed"],
    ]
  );
});

test("applyHits: 覆われた・見えない部品は、印を付けて操作を空にする（表には残す）", () => {
  const { elements } = parseTree('- button "Dismiss"\n- button "Save"\n- link "Budget"\n- button "Off"');
  const hit = applyHits(elements, { button: ["invisible", "ok", "covered"], link: ["covered"] });
  assert.deepEqual(
    hit.map((e) => [e.name, e.operations.length > 0, e.covered ?? false, e.invisible ?? false]),
    [
      ["Dismiss", false, false, true],
      ["Save", true, false, false],
      ["Budget", false, true, false],
      ["Off", false, true, false],
    ]
  );
});

test("applyHits: 結果のない部品と、もともと押せない部品はそのまま", () => {
  const { elements } = parseTree('- button "A" [disabled]\n- button "B"');
  const hit = applyHits(elements, { button: ["covered"] });
  assert.equal(hit[0], elements[0]);
  assert.equal(hit[1], elements[1]);
});

test("parseLine: 引用符で包まれた役割の行を解いて読む（名前に「: 」や「'」がある）", () => {
  assert.deepEqual(parseLine(`- 'button "Total Income Positive amount: 21,067.99"':`), {
    depth: 0,
    role: "button",
    name: "Total Income Positive amount: 21,067.99",
    attrs: {},
    text: null,
  });
  const quoted = parseLine(`  - 'link "Bob''s card: 1" [disabled]': more`);
  assert.equal(quoted.role, "link");
  assert.equal(quoted.name, "Bob's card: 1");
  assert.equal(quoted.attrs.disabled, true);
  assert.equal(quoted.text, "more");
  assert.equal(parseLine(`- "button \\"Rate: 5\\""`).name, "Rate: 5");
});

test("parseLine: ただの文を包んだ行は、文のまま読む", () => {
  assert.deepEqual(parseLine(`- 'Note: hello'`), { depth: 0, role: "text", name: null, attrs: {}, text: "'Note: hello'" });
});

test("parseTree: 包まれた行も部品に数え、同じ役割の nth がページの並びと合う", () => {
  const { elements } = parseTree(`- button "A"\n- 'button "B: 1"':\n- button "C"`);
  assert.deepEqual(
    elements.map((e) => [e.name, e.nth]),
    [
      ["A", 0],
      ["B: 1", 1],
      ["C", 2],
    ]
  );
});

test("parseTree: iframe の中の部品に frame を付け、nth を iframe ごとに数える", () => {
  const tree = [
    '- button "Save"',
    "- dialog:",
    "  - iframe:",
    '    - textbox "Name"',
    '    - button "Save"',
    "    - iframe:",
    '      - button "Deep"',
    '    - button "Cancel"',
    "  - iframe:",
    '    - button "Other"',
    '- button "After"',
  ].join("\n");
  const { elements } = parseTree(tree);
  const pick = (e) => [e.name, e.frame, e.nth];
  assert.deepEqual(elements.map(pick), [
    ["Save", undefined, 0],
    ["Name", "0", 0],
    ["Save", "0", 0],
    ["Deep", "0.0", 0],
    ["Cancel", "0", 1],
    ["Other", "1", 0],
    ["After", undefined, 1],
  ]);
});

// 2026-12-13、Grocy の家事の一覧。行ごとに同じ名前のボタンが並ぶ
const ROWS = [
  '- table "Chores":',
  '  - row "Chore Next":',
  '    - columnheader "Chore"',
  '  - row "Track next chore schedule Skip next chore schedule Mop the kitchen floor 2026-12-07":',
  '    - cell "Track next chore schedule Skip next chore schedule":',
  '      - link "Track next chore schedule":',
  "        - /url: \"#\"",
  '      - link "Skip next chore schedule":',
  "        - /url: \"#\"",
  '      - link "Edit chore"',
  '    - cell "Mop the kitchen floor": Mop the kitchen floor',
  '    - cell "2026-12-07"',
  '  - row "Track next chore schedule Skip next chore schedule Take out the trash":',
  '    - cell "Track next chore schedule Skip next chore schedule":',
  '      - link "Track next chore schedule"',
  '      - link "Skip next chore schedule"',
  '    - cell "Take out the trash"',
  '- link "Track next chore schedule"',
  '- list:',
  '  - listitem:',
  '    - text: Milk',
  '    - button "Remove"',
  '  - listitem:',
  '    - text: Bread',
  '    - button "Remove"',
].join("\n");

test("名前の重なる部品に、行の文字を添える", () => {
  const { elements } = parseTree(ROWS);
  const by = (name) => elements.filter((e) => e.name === name).map((e) => e.row);
  // 重なる名前（Track、Skip）は行の文字から除き、重ならない名前（Edit chore）は残す。セルの名前と中の文字は 1 度だけ
  // 行の中の文字が先、部品の名前（Edit chore）があと
  assert.deepEqual(by("Track next chore schedule"), ["Mop the kitchen floor 2026-12-07 Edit chore", "Take out the trash", undefined]);
  assert.deepEqual(by("Skip next chore schedule"), ["Mop the kitchen floor 2026-12-07 Edit chore", "Take out the trash"]);
  // 名前の重ならない部品には添えない
  assert.deepEqual(by("Edit chore"), [undefined]);
  // 名前の付かないリストの項目は、中の文字で
  assert.deepEqual(by("Remove"), ["Milk", "Bread"]);
});

test("行の文字は長ければ切る", () => {
  const long = "x".repeat(200);
  const { elements } = parseTree([`- row:`, `  - text: ${long}`, '  - button "Go"', "- row:", '  - button "Go"'].join("\n"));
  assert.equal(elements[0].row, `${"x".repeat(120)}…`);
  assert.equal(elements[1].row, undefined);
});

test("placeholder のある入力の値は、子の text から読む", () => {
  const tree = ['- textbox "Product":', "  - /placeholder: Type a product", "  - text: Cheese", '- textbox "Note":', "  - /placeholder: x", "- text: Below"].join("\n");
  const { elements, pageText } = parseTree(tree);
  assert.equal(elements[0].value, "Cheese");
  // 値のない欄の次の行は、画面の文のまま
  assert.equal(elements[1].value, undefined);
  assert.equal(pageText, "Below");
});

test("選ぶ欄の項目を、木のその欄の下に並べ直す。見出しのない欄は変えず、欄の数が合わなければ何も入れない", () => {
  const tree = ['- list:', '  - combobox "A":', '    - option "none" [selected]', '  - button "Go"', '- combobox "B":', '  - option "k"', '- combobox "C"'].join("\n");
  const list = [{ name: "none", selected: false, disabled: false }, { name: 'x "1" \\', selected: true, disabled: true }, { name: "", selected: false, disabled: false }];
  const out = insertOptions(tree, [list, null, [list[1]]]);
  assert.equal(
    out,
    ['- list:', '  - combobox "A":', '    - option "none"', '    - option "x \\"1\\" \\\\" [disabled] [selected]', "    - option", '  - button "Go"', '- combobox "B":', '  - option "k"', '- combobox "C":', '  - option "x \\"1\\" \\\\" [disabled] [selected]'].join("\n"),
  );
  assert.equal(parseLine(out.split("\n")[3]).name, 'x "1" \\');
  assert.equal(insertOptions(tree, [list, null]), tree);
  assert.equal(insertOptions(tree, [[], null, null]), tree);
});
