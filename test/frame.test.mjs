// iframe の中の部品を読み、押せるかを見て、手を行えるか（src/screen.mjs の withFrames・rootOf、src/act.mjs）。
// Chrome を起動するので、playwright-core か Chrome が見つからなければ飛ばす
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { perform } from "../src/act.mjs";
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

// Grocy の形: ダイアログの中の iframe に入力のページ。iframe の中では、Hidden のボタンが覆いの下にある。
// 見えない iframe（display: none）は木に出ないので、数えない
const INNER = `<!DOCTYPE html><style>body{margin:0} .veil{position:fixed;left:0;top:60px;width:300px;height:40px;background:#fff;z-index:2}</style>
<label>Name <input id="name"></label><button id="save" onclick="parent.document.getElementById('saved').textContent = document.getElementById('name').value">Save</button>
<div style="height:10px"></div><button style="position:absolute;top:70px">Hidden</button><div class="veil"></div>`;
const PAGE = `<!DOCTYPE html><body style="margin:0">
<iframe style="display:none" srcdoc="<button>Ghost</button>"></iframe>
<button>Outside</button><p id="saved"></p>
<div role="dialog" aria-label="Create" style="position:absolute;left:100px;top:100px">
  <iframe style="width:400px;height:200px;border:2px solid #000" srcdoc="${INNER.replace(/"/g, "&quot;")}"></iframe>
</div></body>`;

test("iframe の中の部品を読み、押せるかを見て、入れて押せる", async (t) => {
  if (skip) {
    t.skip(skip);
    return;
  }
  const context = await browser.newContext({ viewport: { width: 800, height: 600 } });
  try {
    const page = await context.newPage();
    await page.setContent(PAGE);
    await page.frames()[2]?.waitForLoadState().catch(() => {});
    const screen = await screenForChoice(page);
    const show = (e) => `${e.role} "${e.name}" ${e.frame ?? "-"} ${e.nth}${e.covered ? " covered" : ""}`;
    assert.deepEqual(screen.elements.map(show), ['button "Outside" - 0', 'textbox "Name" 0 0', 'button "Save" 0 0', 'button "Hidden" 0 1 covered']);
    assert.equal(screen.unreadFrames, 0);

    const el = (name) => screen.elements.find((e) => e.name === name);
    assert.equal(await perform(page, screen, { op: "type", target: { element: el("Name"), value: "Garden shed" } }), "ok");
    assert.equal(await perform(page, screen, { op: "tap", target: { element: el("Save") } }), "ok");
    assert.equal(await page.textContent("#saved"), "Garden shed");
  } finally {
    await context.close();
  }
});
