// 通信の終わりまで待つ落ち着き（src/requests.mjs、src/screen.mjs の settle と screenAfter）のテスト。返事の遅い作り物の画面を
// Chrome で開くので、playwright-core か Chrome が見つからなければ飛ばす
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, before, test } from "node:test";
import { perform } from "../src/act.mjs";
import { launch } from "../src/browser.mjs";
import { trackRequests } from "../src/requests.mjs";
import { screenAfter, settle } from "../src/screen.mjs";

const LATE = 2000; // Load の返事の遅れ。画面が変わらないことだけを見る待ち（750 ミリ秒）より長い

const PAGE = `<!DOCTYPE html><html><body>
<button id="load">Load</button>
<button id="hang">Hang</button>
<button id="poll">Poll</button>
<button id="save">Save</button>
<button id="plain">Plain</button>
<div role="status" id="status"></div>
<script>
const status = (text) => { document.getElementById("status").textContent = text; };
document.getElementById("load").onclick = async () => { status(await (await fetch("/late")).text()); };
document.getElementById("hang").onclick = () => { fetch("/hang/" + Date.now()); };
document.getElementById("poll").onclick = () => { setInterval(() => fetch("/poll"), 200); };
document.getElementById("save").onclick = async () => { if ((await fetch("/save")).ok) status("Saved"); };
document.getElementById("plain").onclick = () => status("Plain done");
</script></body></html>`;

let server = null;
let base = "";
let browser = null;
let skip = false;
before(async () => {
  try {
    browser = await launch();
  } catch (error) {
    skip = `ブラウザーを起動できない: ${error.message.split("\n")[0]}`;
    return;
  }
  server = createServer((req, res) => {
    if (req.url === "/") {
      res.writeHead(200, { "content-type": "text/html" });
      res.end(PAGE);
    } else if (req.url === "/save") {
      res.writeHead(200, { "cache-control": "no-store" });
      res.end("{}");
    } else if (req.url === "/late") {
      setTimeout(() => res.end("Loaded"), LATE);
    } else if (!req.url.startsWith("/hang")) {
      res.writeHead(204);
      res.end();
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}/`;
});
after(async () => {
  await browser?.close();
  server?.closeAllConnections();
  await new Promise((resolve) => (server ? server.close(resolve) : resolve()));
});

async function withPage(t, tracked, run) {
  if (skip) {
    t.skip(skip);
    return;
  }
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await page.goto(base);
    if (tracked) trackRequests(page);
    const tap = async (screen, name) => {
      const element = screen.elements.find((e) => e.name === name);
      assert.equal(await perform(page, screen, { op: "tap", target: { element } }), "ok");
    };
    await run(page, tap);
  } finally {
    await context.close();
  }
}
const timed = async (work) => {
  const begun = Date.now();
  const screen = await work();
  return { screen, ms: Date.now() - begun };
};

test("返事を待つ間に何も出さない画面でも、返事が届いてから落ち着いたとみる", (t) =>
  withPage(t, true, async (page, tap) => {
    await tap(await settle(page), "Load");
    const screen = await settle(page);
    assert.equal(screen.settled, true);
    assert.equal(screen.pending, undefined);
    assert.deepEqual(screen.statuses, ["status: Loaded"]);
  }));

test("通信を数えていないページ（fuzz、replay --late）では、今までどおり返事を待たない", (t) =>
  withPage(t, false, async (page, tap) => {
    await tap(await settle(page), "Load");
    const screen = await settle(page);
    assert.equal(screen.settled, true);
    assert.deepEqual(screen.statuses, []);
  }));

for (const name of ["Hang", "Poll"]) {
  test(`終わらない通信（${name}）は timeout で打ち切り、2 回打ち切った宛先はもう待たない`, (t) =>
    withPage(t, true, async (page, tap) => {
      let screen = await settle(page);
      const wait = { quiet: 300, interval: 50, timeout: 1500 };
      for (let i = 0; i < 2; i += 1) {
        await tap(screen, name);
        screen = await settle(page, wait);
        assert.equal(screen.settled, true);
        assert.equal(screen.pending, true, `${i + 1} 回目は打ち切る`);
      }
      await tap(screen, name);
      const third = await settle(page, wait);
      assert.equal(third.settled, true);
      assert.equal(third.pending, undefined, "3 回目は待たない");
    }));
}

test("no-store の返事の中身を読まない通信（終わりの知らせが来ない）を、上限まで待たない", (t) =>
  withPage(t, true, async (page, tap) => {
    let finished = 0;
    page.on("requestfinished", () => (finished += 1));
    await tap(await settle(page), "Save");
    const { screen, ms } = await timed(() => settle(page));
    assert.equal(finished, 0, "この形では、終わりの知らせが来ない");
    assert.deepEqual(screen.statuses, ["status: Saved"]);
    assert.equal(screen.settled, true);
    assert.equal(screen.pending, undefined);
    assert.ok(ms < 3000, `${ms} ミリ秒`);
  }));

test("落ち着いた画面のままなら、手を選ぶ前にもう 1 度は待たない。変わっていれば待つ", (t) =>
  withPage(t, true, async (page, tap) => {
    await tap(await settle(page), "Plain");
    const last = await settle(page);
    const same = await timed(() => screenAfter(page, last));
    assert.equal(same.screen.hash, last.hash);
    assert.equal(same.screen.settled, true);
    assert.ok(same.ms < 700, `${same.ms} ミリ秒`);
    await page.evaluate(() => status("Changed"));
    const changed = await timed(() => screenAfter(page, last));
    assert.deepEqual(changed.screen.statuses, ["status: Changed"]);
    assert.ok(changed.ms >= 750, `${changed.ms} ミリ秒`);
    // 返事の届いていない通信があれば、画面が同じでも待つ
    await tap(changed.screen, "Load");
    const waiting = await screenAfter(page, changed.screen);
    assert.deepEqual(waiting.statuses, ["status: Loaded"]);
  }));
