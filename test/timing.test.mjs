// 返事の時期の確かめ（src/timing.mjs、src/run-timing.mjs）のテスト。決め事は画面なしで、確かめ全体は手元に立てた作り物の
// アプリで見る。アプリには、4 つの形それぞれの競り合いの壊れを持つ版（bug）と、正しく作った版（fixed）があり、bug では
// 4 つとも指摘し、fixed では何も指摘しないかを見る。Chrome を起動するので、playwright-core か Chrome が見つからなければ飛ばす
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, before, test } from "node:test";
import { launch } from "../src/browser.mjs";
import { KINDS, watchPage } from "../src/invariants.mjs";
import { pickRuns, runTiming } from "../src/run-timing.mjs";
import { deltaOf, inputChangeKind, newFindings, planProbes, writeFinding } from "../src/timing.mjs";

const step = (op, xhr, delta = {}, shape = "s") => ({ op, xhr, delta, shape });

test("どの手で試すかを、対照の 2 回から決める", () => {
  const a = [step("tap", 1), step("tap", 0), step("type", 0), step("type", 6), step("tap", 2, { items: 1 }), step("tap", 1, { items: 1 }, "x")];
  const b = [step("tap", 1), step("tap", 0), step("type", 0), step("type", 5), step("tap", 2, { items: 1 }), step("tap", 1, { items: 2 }, "y")];
  const plan = planProbes(a, b);
  // 打つ手 2 の前で問い合わせた最も近い手は 0。打つ手 3 は、前の窓（0〜2）と重ならない範囲に問い合わせた手がない
  assert.deepEqual(plan.late, [{ from: 0, to: 2 }]);
  assert.deepEqual(plan.reversed, [3]);
  // 2 回で行の数の変わり方が違う手（5）は、比べられないので試さない
  assert.deepEqual(plan.writes, [4]);
  assert.deepEqual(plan.stableShape, [0, 1, 2, 3, 4]);
});

test("同じ道筋の回は、最初の 1 回だけ使う", () => {
  const act = (name, ordinal = 0, value) => ({ act: { op: value === undefined ? "tap" : "type", role: "button", name, ordinal, ...(value === undefined ? {} : { value }) } });
  const run = (driver, goal, n, steps, result = "reached") => ({ driver, goal, run: n, result, steps });
  const records = [
    run("jev", "g1", 1, [act("Save 12.50")]),
    // 名前の数字だけが違う（デモの金額）のは、同じ道筋
    run("jev", "g1", 2, [act("Save 8.00")]),
    // 順番が違えば、別の道筋
    run("jev", "g1", 3, [act("Save 12.50", 1)]),
    // 入れた値が違えば、別の道筋
    run("jev", "g1", 4, [act("Amount", 0, "2")]),
    run("jev", "g1", 5, [act("Amount", 0, "3")]),
    // 目的が違えば、別の道筋
    run("jev", "g2", 1, [act("Save 12.50")]),
    // 届かなかった回は、既定では使わない
    run("random", "g1", 1, [act("Save 12.50")], "limit"),
  ];
  const info = { name: "x" };
  const { use, skipped } = pickRuns(records, {}, info);
  assert.deepEqual(use.map((r) => `${r.goal}#${r.run}`), ["g1#1", "g1#3", "g1#4", "g1#5", "g2#1"]);
  assert.match(skipped.join("\n"), /jev g1 run2: jev g1 run1 と同じ道筋/);
  assert.equal(pickRuns(records, { each: undefined }, info).use.length, 6);
});

test("行の数の違いと、書いた手の比べ", () => {
  assert.deepEqual(deltaOf({ items: [1], logs: [1, 2] }, { items: [1, 2], logs: [1, 2] }), { items: 1 });
  assert.equal(deltaOf(null, { items: [] }), null);
  assert.equal(writeFinding("double-action", { items: 1 }, { items: 1 }, "x"), null);
  assert.equal(writeFinding("double-action", { items: 1 }, { items: 2 }, "x").kind, "double-action");
  // 2 回押して少なくなったのは、二重ではない
  assert.equal(writeFinding("double-action", { items: 1, logs: 1 }, { items: 1 }, "x"), null);
  assert.equal(writeFinding("navigate-away", { items: 1, logs: 1 }, { items: 1 }, "x").kind, "write-mismatch");
  // 何も書かれなかったのは、取り消しと同じ（記録だけ）
  assert.equal(writeFinding("navigate-away", { items: 1, logs: 1 }, {}, "x").kind, "write-lost");
});

test("書き換わりの分け方と、対照に出た指摘を除くこと", () => {
  assert.equal(inputChangeKind({ connected: true, before: ["Ready"], after: ["Ready"] }), "input-changed");
  assert.equal(inputChangeKind({ connected: true, before: [], after: ["Amount reset to 1"] }), "input-changed-notified");
  assert.equal(inputChangeKind({ connected: false, before: [], after: [] }), "input-recreated");
  const control = { findings: [{ kind: "console", detail: "x" }] };
  assert.deepEqual(newFindings([{ kind: "console", detail: "x" }, { kind: "exception", detail: "y" }], [control]), [{ kind: "exception", detail: "y" }]);
});

// 作り物のアプリ。品目を選ぶと品目の情報を問い合わせ、数を既定の値にする。探す欄は打つたびに問い合わせる。保存は品目の行と、
// bug ではそのあとに 2 つめの問い合わせで明細の行を書く
const page = (mode) => `<!DOCTYPE html><html><body>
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
  const p = await (await fetch("/api/product")).json();
  if (!fixed || !dirty) amount.value = p.default;
};
let seq = 0;
document.getElementById("search").addEventListener("input", async (e) => {
  const q = e.target.value; const mine = ++seq;
  const r = await (await fetch("/api/search?q=" + encodeURIComponent(q))).json();
  if (fixed && mine !== seq) return;
  document.getElementById("results").innerHTML = "<li>Results for " + r.q + "</li>";
});
document.getElementById("save").onclick = async (e) => {
  if (fixed) e.target.disabled = true;
  const r = await (await fetch("/api/save", { method: "POST", body: fixed ? "both" : "item" })).json();
  if (!fixed) await fetch("/api/detail", { method: "POST" });
  document.getElementById("status").textContent = "Saved " + r.id;
  if (fixed) e.target.disabled = false;
};
</script></body></html>`;

let server = null;
let base = "";
let mode = "bug";
let data = { items: [], details: [] };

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
    const url = new URL(req.url, "http://x");
    const json = (body) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      if (url.pathname === "/") {
        res.writeHead(200, { "content-type": "text/html" });
        res.end(page(mode));
      } else if (url.pathname === "/api/product") json({ default: 1 });
      else if (url.pathname === "/api/search") json({ q: url.searchParams.get("q") });
      else if (url.pathname === "/api/save") {
        data.items.push({ id: data.items.length + 1 });
        if (body === "both") data.details.push({ id: data.details.length + 1 });
        json({ id: data.items.length });
      } else if (url.pathname === "/api/detail") {
        data.details.push({ id: data.details.length + 1 });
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

const app = {
  name: "timing-fixture",
  description: "A test page.",
  goals: { g1: { text: "Save Cheese.", values: [], reached: async () => true } },
  async fresh(b) {
    data = { items: [], details: [] };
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
const RECORD = {
  app: { name: "timing-fixture" },
  driver: "jev",
  goal: "g1",
  run: 1,
  result: "reached",
  steps: [act("tap", "button", "Pick Cheese"), act("type", "spinbutton", "Amount", "2"), act("type", "searchbox", "Search", "Cheese"), act("tap", "button", "Save")],
};

// 形ごとの壊れの種類（記録だけの指摘は、コンソールのエラーのように出たり出なかったりするので比べない）
// 作り物のアプリはすぐに返事を返すので、画面が落ち着いたとみるまでの待ちを短くする（既定の 750 ミリ秒では 2 件で 2 分）
const QUIET = 200;

const kindsOf = (results) => Object.fromEntries(Object.entries(results[0].forms).map(([form, f]) => [form, f.findings.filter((x) => KINDS[x.kind] === "break").map((x) => x.kind)]));

test("競り合いの壊れを持つ版では、4 つの形がそれぞれ指摘する", { timeout: 180000 }, async (t) => {
  if (skip) {
    t.skip(skip);
    return;
  }
  mode = "bug";
  const results = await runTiming(app, {}, [RECORD], { quiet: QUIET });
  assert.equal(results[0].controlError, undefined);
  assert.deepEqual(kindsOf(results), {
    "late-response": ["input-changed"],
    reversed: ["stale-response"],
    "double-action": ["double-action"],
    "navigate-away": ["write-mismatch"],
  });
});

test("正しく作った版では、どの形も指摘しない", { timeout: 180000 }, async (t) => {
  if (skip) {
    t.skip(skip);
    return;
  }
  mode = "fixed";
  const results = await runTiming(app, {}, [RECORD], { quiet: QUIET });
  assert.equal(results[0].controlError, undefined);
  assert.deepEqual(kindsOf(results), { "late-response": [], reversed: [], "double-action": [], "navigate-away": [] });
  // 試す手は、bug の版と同じだけ見つかっている（何も試さずに指摘なし、ではない）
  for (const f of Object.values(results[0].forms)) assert.equal(f.tried.length, 1);
});
