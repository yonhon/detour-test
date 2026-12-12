// 押せるかの見分け（src/screen.mjs の hitTest）を、作った画面で確かめる。見分けが Playwright の試し押し（押さずに、
// 押せるかだけを見る）と合うかを見る。Chrome を起動するので、playwright-core か Chrome が見つからなければ飛ばす
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { launch } from "../src/browser.mjs";
import { screenForChoice } from "../src/screen.mjs";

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

// 画面に張り付いた見出し（nav）と、その上のお知らせ（.toast）。本文はページごとスクロールし、メニュー（.menu）は本文と一緒に動く
const PAGE = `<!DOCTYPE html><html><head><style>
  body { margin: 0 }
  nav { position: fixed; top: 0; left: 0; right: 0; height: 60px; background: #eee; z-index: 10 }
  nav a { position: absolute; right: 20px; top: 20px }
  .toast { position: fixed; top: 5px; right: 5px; width: 300px; height: 50px; background: #cfc; z-index: 20 }
  main { position: relative; height: 3000px }
  main button { position: absolute; left: 20px }
  .menu { position: absolute; left: 10px; top: 700px; width: 200px; height: 100px; background: #fff; z-index: 5 }
</style></head><body>
  <nav><a href="#">Home</a></nav>
  <div class="toast">Saved</div>
  <main>
    <button style="top: 500px">Row</button>
    <button style="top: 720px">Under menu</button>
    <div class="menu">menu text</div>
  </main>
</body></html>`;

test("固定の見出しの下に入った部品は押せる。固定のお知らせの下の、固定の見出しの中の部品と、一緒に動くメニューの下の部品は押せない", async (t) => {
  if (skip) {
    t.skip(skip);
    return;
  }
  const context = await browser.newContext({ viewport: { width: 1000, height: 800 } });
  try {
    const page = await context.newPage();
    await page.setContent(PAGE);
    // Row を見出しの下（画面の上から 20 ピクセル）へ
    await page.evaluate(() => window.scrollTo(0, 480));
    const screen = await screenForChoice(page);
    const covered = (name) => Boolean(screen.elements.find((e) => e.name === name)?.covered);
    const trial = (role, name) =>
      page
        .getByRole(role, { name, exact: true })
        .click({ trial: true, timeout: 1500 })
        .then(() => true, () => false);

    assert.equal(covered("Row"), false);
    assert.equal(covered("Home"), true);
    assert.equal(covered("Under menu"), true);
    // 見分けが Playwright と合う
    assert.equal(await trial("button", "Row"), true);
    assert.equal(await trial("link", "Home"), false);
    assert.equal(await trial("button", "Under menu"), false);
  } finally {
    await context.close();
  }
});
