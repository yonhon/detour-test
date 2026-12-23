// 広く探す（src/run-explore.mjs）の全体のテストが使う、作り物のアプリ（explore-back、explore-races、explore-carry の
// test.mjs）。1 件に 30〜90 秒かかるので、同時に流れるように 1 件ずつのファイルに分けている（node --test はファイルごとに
// 別のプロセスで流す）。読み込むと、そのファイルのテストの前後に、サーバーと Chrome を起動して止める。playwright-core か
// Chrome が見つからなければ、skip に訳が入る
import { createServer } from "node:http";
import { after, before } from "node:test";
import { launch } from "../src/browser.mjs";
import { watchPage } from "../src/invariants.mjs";

const PAGE = `<!DOCTYPE html><html><body>
<h1>Fixture</h1>
<button id="next">Next</button>
<button>Red</button>
<button>Green</button>
<label>Note <input id="note"></label>
<button id="save">Save</button>
<div role="status" id="status"></div>
<script>
let pushed = 0;
document.getElementById("next").onclick = () => { pushed += 1; history.pushState({}, "", "#p" + pushed); };
addEventListener("popstate", () => { throw new Error("popped back after Next " + pushed); });
document.getElementById("save").onclick = async () => {
  await fetch("/api/save", { method: "POST", body: document.getElementById("note").value });
  document.getElementById("status").textContent = "Saved";
};
</script></body></html>`;

// 速いときだけ起きる異常 2 つ。Load の返事（1.5 秒遅れて返る）が届く前に Use を押すと例外（返事の遅れで、人の速さでも起きる）。
// Start から 1.5 秒たつ前に Finish を押すと例外（通信がない。速いときだけ）。
// 待つ間は、読み込み中の表示のように status の文を 0.1 秒ごとに変え続ける。人の速さは画面が変わらなくなるまで待つので、
// 待ちの長さによらず終わったあとに押す。速い区切りは 1.5 秒のうちに次を押せばよい（0.4 秒で文を変えずにいたときは、
// 遅い macOS の実行機で速い区切りが間に合わないことがあった。文を変えずに待ちだけを延ばすと、人の速さでも起きる）
const RACES = `<!DOCTYPE html><html><body>
<h1>Races</h1>
<button id="load">Load</button>
<button id="use">Use</button>
<button id="start">Start</button>
<button id="finish">Finish</button>
<button>Red</button>
<div role="status" id="status"></div>
<script>
let data = { items: [] };
let ready = true;
const status = (text) => { document.getElementById("status").textContent = text; };
// 終わるまで、文を変え続ける
const busy = async (label, work) => {
  let n = 0;
  status(label);
  const tick = setInterval(() => status(label + " " + (n += 1)), 100);
  try { return await work; } finally { clearInterval(tick); status(label + " done"); }
};
document.getElementById("load").onclick = async () => { data = null; data = await busy("Loading", fetch("/api/data").then((r) => r.json())); };
document.getElementById("use").onclick = () => { status("Used " + data.items.length); };
document.getElementById("start").onclick = async () => { ready = false; await busy("Starting", new Promise((done) => setTimeout(done, 1500))); ready = true; };
document.getElementById("finish").onclick = () => { if (!ready) throw new Error("finished before ready"); status("Finished"); };
</script></body></html>`;

// データが積み重なって初めて起きる異常。Add で数を 1 つ足して保存し（localStorage）、数が 12 以上で Show を押すと例外。
// 速い区切りは 8 手なので、区切りごとにデータを初めに戻すと届かない
const ACCUM = `<!DOCTYPE html><html><body>
<h1>Accum</h1>
<button id="add">Add</button>
<button id="show">Show</button>
<button>Red</button>
<div role="status" id="status"></div>
<script>
const count = () => Number(localStorage.getItem("count") || 0);
document.getElementById("add").onclick = () => { localStorage.setItem("count", count() + 1); document.getElementById("status").textContent = "Added " + count(); };
document.getElementById("show").onclick = () => { if (count() >= 12) throw new Error("too many: " + count()); document.getElementById("status").textContent = "Count " + count(); };
</script></body></html>`;

let server = null;
export let base = "";
export let browser = null;
export let skip = false;
before(async () => {
  try {
    browser = await launch();
  } catch (error) {
    skip = `ブラウザーを起動できない: ${error.message.split("\n")[0]}`;
    return;
  }
  server = createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      if (req.url === "/" || req.url === "/races" || req.url === "/accum") {
        res.writeHead(200, { "content-type": "text/html" });
        res.end({ "/": PAGE, "/races": RACES, "/accum": ACCUM }[req.url]);
      } else if (req.url === "/api/data") {
        setTimeout(() => {
          res.writeHead(200, { "content-type": "application/json" });
          res.end('{"items":[1,2]}');
        }, 1500);
      } else if (req.url === "/api/save") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end("{}");
      } else {
        res.writeHead(204);
        res.end();
      }
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}/`;
});
after(async () => {
  await browser?.close();
  await new Promise((resolve) => (server ? server.close(resolve) : resolve()));
});

// 作り物のアプリの部品。path は開くページ
export function fixtureApp(path, text) {
  return {
    name: "explore-fixture",
    description: "A test page.",
    goals: { g1: { text, values: ["hello"], reached: async () => false } },
    async fresh() {
      const context = await browser.newContext();
      const page = await context.newPage();
      const watcher = watchPage(page);
      await page.goto(base + path);
      return { context, page, watcher };
    },
    ready: async () => {},
    launch: async () => ({ newContext: (o) => browser.newContext(o), close: async () => {} }),
  };
}
