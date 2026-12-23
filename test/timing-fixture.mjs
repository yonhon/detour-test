// 返事の時期の確かめ（src/run-timing.mjs）の全体のテストが使う、作り物のアプリ（timing-bug、timing-fixed、timing-origin の
// test.mjs）。アプリには、4 つの形それぞれの競り合いの異常を持つ版（bug）と、正しく作った版（fixed）がある。1 件に 30〜50 秒
// かかるので、同時に流れるように 1 件ずつのファイルに分けている（node --test はファイルごとに別のプロセスで流す）。読み込むと、
// そのファイルのテストの前後に、サーバーと Chrome を起動して止める。playwright-core か Chrome が見つからなければ、skip に訳が入る
import { createServer } from "node:http";
import { after, before } from "node:test";
import { launch } from "../src/browser.mjs";
import { KINDS, watchPage } from "../src/invariants.mjs";

// 作り物のアプリ。品目を選ぶと品目の情報を問い合わせ、数を既定の値にする。探す欄は打つたびに問い合わせる。保存は品目の行を
// 足す。bug では、そのあとに 2 つめの問い合わせで行の status を書き換える（待つ間に移ると、行の数は同じで中身だけが違う）。
// 行には、回ごとに変わる日時の欄もある（比べる欄から外れることを見る）
// api は問い合わせの先（既定は同じ出どころ）。別の出どころにすると、アプリの apiOrigins で止める先に足す
const page = (mode, api = "") => `<!DOCTYPE html><html><body>
<button id="pick">Pick Cheese</button>
<label>Amount <input id="amount" type="number" value=""></label>
<label>Search <input id="search" type="search"></label>
<ul id="results" aria-label="Results"></ul>
<button id="save">Save</button>
<div role="status" id="status"></div>
<script>
const fixed = ${mode === "fixed"};
const amount = document.getElementById("amount");
let dirty = false;
amount.addEventListener("input", () => { dirty = true; });
document.getElementById("pick").onclick = async () => {
  const p = await (await fetch("${api}/api/product")).json();
  if (!fixed || !dirty) amount.value = p.default;
};
let seq = 0;
document.getElementById("search").addEventListener("input", async (e) => {
  const q = e.target.value; const mine = ++seq;
  const r = await (await fetch("${api}/api/search?q=" + encodeURIComponent(q))).json();
  if (fixed && mine !== seq) return;
  document.getElementById("results").innerHTML = "<li>Results for " + r.q + "</li>";
});
document.getElementById("save").onclick = async (e) => {
  if (fixed) e.target.disabled = true;
  const r = await (await fetch("${api}/api/save", { method: "POST", body: fixed ? "both" : "item" })).json();
  if (!fixed) await fetch("${api}/api/detail", { method: "POST" });
  document.getElementById("status").textContent = "Saved " + r.id;
  if (fixed) e.target.disabled = false;
  // 保存の窓が閉じるのと同じく、保存し終えたら押せなくなる（返事を待って 2 回押しても、2 回目は押せない）
  e.target.hidden = true;
};
</script></body></html>`;

let server = null;
export let base = "";
let mode = "bug";
// 問い合わせの先。"" は同じ出どころ。別の出どころの版は、同じサーバーを localhost の名前で指す（127.0.0.1 と出どころが違う）
let api = "";
let data = { items: [] };

// 開く版（bug か fixed）と、問い合わせの先を決める
export function serve(version, origin = "") {
  mode = version;
  api = origin;
}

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
    const url = new URL(req.url, "http://x");
    const json = (body) => {
      res.writeHead(200, { "content-type": "application/json", "access-control-allow-origin": "*" });
      res.end(JSON.stringify(body));
    };
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      if (url.pathname === "/") {
        res.writeHead(200, { "content-type": "text/html" });
        res.end(page(mode, api));
      } else if (url.pathname === "/api/product") json({ default: 1 });
      else if (url.pathname === "/api/search") json({ q: url.searchParams.get("q") });
      else if (url.pathname === "/api/save") {
        data.items.push({ id: data.items.length + 1, status: body === "both" ? "done" : "new", created: new Date().toISOString() });
        json({ id: data.items.length });
      } else if (url.pathname === "/api/detail") {
        data.items[data.items.length - 1].status = "done";
        json({});
      } else if (url.pathname === "/api/data") json(data);
      else if (url.pathname === "/favicon.ico") {
        // ないと、ブラウザーが取りに来て 404 のコンソールのエラーが、回によって出たり出なかったりする
        res.writeHead(204);
        res.end();
      } else {
        res.writeHead(404);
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

export const app = {
  name: "timing-fixture",
  description: "A test page.",
  goals: { g1: { text: "Save Cheese.", values: [], reached: async () => true } },
  async fresh(b) {
    data = { items: [] };
    const context = await b.newContext();
    const p = await context.newPage();
    const watcher = watchPage(p);
    await p.goto(base);
    return { context, page: p, watcher };
  },
  ready: async () => {},
  snapshot: (p) => p.evaluate(async () => (await fetch("/api/data")).json()),
};

const act = (op, role, name, value) => ({ act: { op, role, name, ordinal: 0, ...(value === undefined ? {} : { value }) }, chosen: `${op} ${role} "${name}"` });
export const RECORD = {
  app: { name: "timing-fixture" },
  driver: "jev",
  goal: "g1",
  run: 1,
  result: "reached",
  steps: [act("tap", "button", "Pick Cheese"), act("type", "spinbutton", "Amount", "2"), act("type", "searchbox", "Search", "Cheese"), act("tap", "button", "Save")],
};

// 作り物のアプリはすぐに返事を返すので、画面が落ち着いたとみるまでの待ちを短くする（既定の 750 ミリ秒では 2 件で 2 分）
export const QUIET = 200;

// 形ごとの異常の種類（記録だけの指摘は、コンソールのエラーのように出たり出なかったりするので比べない）
export const kindsOf = (results) => Object.fromEntries(Object.entries(results[0].forms).map(([form, f]) => [form, f.findings.filter((x) => KINDS[x.kind] === "break").map((x) => x.kind)]));
