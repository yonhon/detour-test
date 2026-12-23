// 手を行う部品（src/act.mjs）を、作った画面で確かめる。Chrome を起動するので、playwright-core か Chrome が見つからなければ飛ばす
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { perform } from "../src/act.mjs";
import { launch } from "../src/browser.mjs";
import { watchPage } from "../src/invariants.mjs";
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

// <optgroup> の中の項目は Playwright の木に出ないが、getByRole("option") は数える（2026-12-20、field_plan の g5）
const GROUPED = (target) => `<!DOCTYPE html><select aria-label="Target"><optgroup label="Area A">${target}<option>Bed 2</option></optgroup></select>
<select id="a" aria-label="Crop of this planting"><option>None</option><option>Bean</option></select>
<select id="b" aria-label="Crop to add"><option>None</option><option>Bean</option></select>`;

test("<optgroup> の中の項目も読み、押すとその項目を選ぶ。見出しか項目が隠れているものは出さず、押せないものは操作を持たない", async (t) => {
  if (skip) {
    t.skip(skip);
    return;
  }
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    const page1 = `<select id="s" aria-label="Target"><option>None</option><optgroup label="A"><option>Bed: "1"</option><option hidden>Gone</option></optgroup>
<optgroup label="B" disabled><option>Bed 2</option></optgroup><optgroup label="C" hidden><option>Bed 3</option></optgroup><option>Last</option></select><button>Save</button>`;
    const check = async (root) => {
      const screen = await screenForChoice(page);
      const options = screen.elements.filter((e) => e.role === "option");
      assert.deepEqual(options.map((e) => [e.name, e.operations.length > 0, Boolean(e.selected)]), [["None", true, true], ['Bed: "1"', true, false], ["Bed 2", false, false], ["Last", true, false]]);
      assert.equal(await perform(page, screen, { op: "tap", target: { element: options[1] } }), "ok");
      assert.equal(await root.locator("#s").inputValue(), 'Bed: "1"');
    };
    await page.setContent(`<!DOCTYPE html>${page1}`);
    await check(page);
    // モーダルの窓の中（後ろの欄は読まない）と、iframe の中
    await page.setContent(`<!DOCTYPE html><select aria-label="Behind"><optgroup label="Z"><option>Z1</option></optgroup></select><dialog>${page1}</dialog>`);
    await page.evaluate(() => document.querySelector("dialog").showModal());
    await check(page);
    await page.setContent(`<!DOCTYPE html><iframe srcdoc='${page1.replaceAll("'", "&#39;")}'></iframe>`);
    await page.frameLocator("iframe").locator("#s").waitFor();
    await check(page.frameLocator("iframe"));
  } finally {
    await context.close();
  }
});

test("木に出ない部品をページが数えて順番がずれても、同じ名前の別の部品に当てない。名前で指し直し、指せなければ tool-miss", async (t) => {
  if (skip) {
    t.skip(skip);
    return;
  }
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    // 見出しの中の項目を木に入れられなかったときの形にする（項目を外し、順番を振り直す）
    const withoutGrouped = (screen, count) => {
      let nth = -1;
      const options = screen.elements.filter((e) => e.role === "option").slice(count).map((e) => ({ ...e, nth: (nth += 1) }));
      return { ...screen, elements: [...screen.elements.filter((e) => e.role !== "option"), ...options] };
    };
    const tapSecondBean = async () => {
      const screen = withoutGrouped(await readScreen(page), 2);
      const beans = screen.elements.filter((e) => e.role === "option" && e.name === "Bean");
      assert.equal(beans.length, 2);
      assert.equal(screen.elements.some((e) => e.name === "Bed 2"), false);
      return perform(page, screen, { op: "tap", target: { element: beans[1] } });
    };
    // 前の optgroup の項目のぶん nth がずれる。同じ名前の項目の中の 2 番目として、2 つ目の欄の Bean を選ぶ
    await page.setContent(GROUPED("<option>Bed 1</option>"));
    assert.equal(await tapSecondBean(), "ok");
    assert.equal(await page.inputValue("#a"), "None");
    assert.equal(await page.inputValue("#b"), "Bean");
    // 木に出ない項目にも同じ名前（Bean）があると、どれが木の 2 番目か分からない。当て推量で選ばない
    await page.setContent(GROUPED("<option>Bean</option>"));
    assert.equal(await tapSecondBean(), "tool-miss");
    assert.equal(await page.inputValue("#a"), "None");
    assert.equal(await page.inputValue("#b"), "None");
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

// 品目の欄を離れると、品目の読み込み（遅れて返る）が始まり、返ってくると数を 1 に戻す画面（Grocy の Consume の形）
const RACE = `<!DOCTYPE html><label>Product <input id="product"></label><label>Amount <input id="amount" value="1"></label>
<label>Note <input id="note"></label><label>Servings <input id="servings" type="number" value="1"></label>
<script>
  // 数の欄が空になると、読み込みのあとで 1 に戻す（Grocy の Desired servings の形）
  document.getElementById("servings").addEventListener("input", async (e) => {
    if (e.target.value !== "") return;
    await fetch("/api/product");
    e.target.value = "1";
  });
  document.getElementById("product").addEventListener("blur", async () => {
    await fetch("/api/product");
    document.getElementById("amount").value = "1";
  });
</script>`;

test("入れた値が、通信のあとで書き換わったら input-changed を指摘する。書き換わらなければ指摘しない", async (t) => {
  if (skip) {
    t.skip(skip);
    return;
  }
  const context = await browser.newContext();
  try {
    await context.route("http://detour.test/**", async (route) => {
      if (route.request().url().endsWith("/api/product")) {
        await new Promise((resolve) => setTimeout(resolve, 400));
        await route.fulfill({ body: "{}" });
      } else {
        await route.fulfill({ contentType: "text/html", body: RACE });
      }
    });
    const page = await context.newPage();
    const watcher = watchPage(page);
    await page.goto("http://detour.test/");
    const screen = await readScreen(page);
    const el = (name) => screen.elements.find((e) => e.name === name);
    const act = (name, value) => perform(page, screen, { op: "type", target: { element: el(name), value } });

    assert.equal(await act("Product", "Yogurt"), "ok");
    assert.equal(await act("Amount", "2"), "ok");
    const found = watcher.drain();
    assert.equal(found.length, 1);
    assert.equal(found[0].kind, "input-changed");
    assert.match(found[0].detail, /textbox "Amount" に "2" を入れたが、通信のあと "1"/);

    // 読み込みの始まらない欄では、指摘しない
    assert.equal(await act("Note", "fresh"), "ok");
    assert.deepEqual(watcher.drain(), []);

    // 数の欄に文字を打つと、欄ははじめから受け付けない（空になる）。あとでアプリが 1 に戻しても、書き換わりではない
    assert.equal(await act("Servings", "Freezer"), "ok");
    assert.deepEqual(watcher.drain(), []);
  } finally {
    await context.close();
  }
});

test("足して打つ手（append）は、欄を空にせず、今の値のうしろに打つ。数の欄でも、日付の欄は置き換える", async (t) => {
  if (skip) {
    t.skip(skip);
    return;
  }
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await page.setContent(`<label>Days <input id="days" type="number" value="12"></label>
<label>Note <input id="note" value="ab"></label>
<label>When <input id="when" type="date" value="2026-12-01"></label>`);
    const screen = await readScreen(page);
    const el = (name) => screen.elements.find((e) => e.name === name);
    for (const fast of [false, true]) {
      await page.fill("#days", "12");
      await page.fill("#note", "ab");
      assert.equal(await perform(page, screen, { op: "type", target: { element: el("Days"), value: "345", append: true } }, { fast }), "ok");
      assert.equal(await page.inputValue("#days"), "12345");
      assert.equal(await perform(page, screen, { op: "type", target: { element: el("Note"), value: "cd", append: true } }, { fast }), "ok");
      assert.equal(await page.inputValue("#note"), "abcd");
      // 置き換える手は、今までどおり空にしてから打つ
      assert.equal(await perform(page, screen, { op: "type", target: { element: el("Note"), value: "xy" } }, { fast }), "ok");
      assert.equal(await page.inputValue("#note"), "xy");
    }
    assert.equal(await perform(page, screen, { op: "type", target: { element: el("When"), value: "2026-12-14", append: true } }), "ok");
    assert.equal(await page.inputValue("#when"), "2026-12-14");
  } finally {
    await context.close();
  }
});
