// 手を行う部品（src/act.mjs）を、作った画面で確かめる。Chrome を起動するので、playwright-core か Chrome が見つからなければ飛ばす
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { perform } from "../src/act.mjs";
import { launch } from "../src/browser.mjs";
import { readScreen, screenForChoice } from "../src/screen.mjs";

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

const PAGE = `<!DOCTYPE html><label>Location <select id="where">
  <option value="1">All</option>
  <option value="2">
    Fridge
  </option>
  <option value="3">Freezer</option>
  <option value="4">Pantry (Default location)</option>
  <option value="5">Fr</option>
</select></label>`;

test("選ぶ欄（<select>）に入れる手は、値と同じ表示か、値で始まるただ 1 つの項目を選ぶ。ないなら、そう言って失敗にする", async (t) => {
  if (skip) {
    t.skip(skip);
    return;
  }
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await page.setContent(PAGE);
    const screen = await readScreen(page);
    const element = screen.elements.find((e) => e.role === "combobox");
    assert.equal(element.name, "Location");
    const act = (op, value) => perform(page, screen, { op, target: { element, value } });

    assert.equal(await act("type", "Fridge"), "ok");
    assert.equal(await page.inputValue("#where"), "2");
    assert.equal(await act("submit", "Freezer"), "ok");
    assert.equal(await page.inputValue("#where"), "3");
    assert.match(await act("type", "Milk"), /^failed: 選べる項目にない値 "Milk"（All、Fridge、Freezer、Pantry \(Default location\)、Fr）/);
    assert.equal(await page.inputValue("#where"), "3");
    // 同じ表示がなければ、値で始まる項目が 1 つだけのときに選ぶ。2 つ以上なら選ばない
    assert.equal(await act("type", "Pantry"), "ok");
    assert.equal(await page.inputValue("#where"), "4");
    assert.equal(await act("type", "Fr"), "ok");
    assert.equal(await page.inputValue("#where"), "5");
    assert.match(await act("type", "F"), /^failed: 選べる項目にない値 "F"/);
  } finally {
    await context.close();
  }
});

// Bootstrap のチェックボックスの形。本物の入力は透明（opacity: 0、z-index: -1）で、ラベルの左にずらしてあり、横のメニュー
// （固定）の後ろに入っている。人はラベルを押す
const CUSTOM = `<!DOCTYPE html><html><head><style>
  body { margin: 0 }
  aside { position: fixed; left: 0; top: 0; bottom: 0; width: 120px; background: #eee; z-index: 5 }
  main { margin-left: 120px; padding: 20px 0 }
  .box { position: relative; padding-left: 0 }
  .box input { position: absolute; left: -40px; z-index: -1; opacity: 0 }
</style></head><body>
  <aside><a href="#">Menu</a></aside>
  <main><div class="box"><input type="checkbox" id="spoiled"><label for="spoiled">Spoiled</label></div></main>
</body></html>`;

test("透明な入力にラベルがあれば、押せるかをラベルで見て、押す手はラベルを押す", async (t) => {
  if (skip) {
    t.skip(skip);
    return;
  }
  const context = await browser.newContext({ viewport: { width: 800, height: 600 } });
  try {
    const page = await context.newPage();
    await page.setContent(CUSTOM);
    // 入力そのものは押せない（横のメニューが受け取る）
    assert.equal(await page.getByRole("checkbox").click({ trial: true, timeout: 1000 }).then(() => true, () => false), false);
    const screen = await screenForChoice(page);
    const element = screen.elements.find((e) => e.role === "checkbox");
    assert.equal(element.name, "Spoiled");
    assert.equal(Boolean(element.covered), false);
    assert.equal(await perform(page, screen, { op: "tap", target: { element } }), "ok");
    assert.equal(await page.isChecked("#spoiled"), true);
  } finally {
    await context.close();
  }
});
