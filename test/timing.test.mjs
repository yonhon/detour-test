// 返事の時期の確かめ（src/timing.mjs、src/run-timing.mjs）のテスト。決め事は画面なしで、確かめ全体は手元に立てた作り物の
// アプリで見る。アプリには、4 つの形それぞれの競り合いの異常を持つ版（bug）と、正しく作った版（fixed）があり、bug では
// 4 つとも指摘し、fixed では何も指摘しないかを見る。Chrome を起動するので、playwright-core か Chrome が見つからなければ飛ばす
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, before, test } from "node:test";
import { launch } from "../src/browser.mjs";
import { KINDS, watchPage } from "../src/invariants.mjs";
import { pickRuns, runTiming } from "../src/run-timing.mjs";
import { changeOf, confirmWriteFinding, contentDiff, deltaOf, inputChangeKind, newFindings, planProbes, repeatWriteFinding, stableKeys, writeFinding } from "../src/timing.mjs";

// 行の数の違いだけを持つ手（足された行は中身なし）
const changeFrom = (delta) => Object.fromEntries(Object.entries(delta).map(([t, d]) => [t, { added: Array.from({ length: d }, () => ({})), removed: [] }]));
const step = (op, xhr, delta = {}, shape = "s") => ({ op, xhr, delta, change: changeFrom(delta), shape });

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
  const w = (delta) => ({ delta, change: changeFrom(delta) });
  assert.equal(writeFinding("double-action", w({ items: 1 }), w({ items: 1 }), "x"), null);
  assert.equal(writeFinding("double-action", w({ items: 1 }), w({ items: 2 }), "x").kind, "double-action");
  // 2 回押して少なくなったのは、二重ではない
  assert.equal(writeFinding("double-action", w({ items: 1, logs: 1 }), w({ items: 1 }), "x"), null);
  assert.equal(writeFinding("navigate-away", w({ items: 1, logs: 1 }), w({ items: 1 }), "x").kind, "write-mismatch");
  // 何も書かれなかったのは、取り消しと同じ（記録だけ）
  assert.equal(writeFinding("navigate-away", w({ items: 1, logs: 1 }), w({}), "x").kind, "write-lost");
  // 写しがなければ比べない
  assert.equal(writeFinding("navigate-away", w({ items: 1 }), { delta: null, change: null }, "x"), null);
});

test("待つ間の 2 回押しが、返事を待って 2 回押したときと同じなら、押すたびに書く手とみる", () => {
  const w = (delta) => ({ delta, change: changeFrom(delta) });
  const f = writeFinding("double-action", w({ beds: 1 }), w({ beds: 2 }), "x");
  assert.equal(f.kind, "double-action");
  // 足すボタン: 待って 2 回押しても 2 本
  assert.equal(repeatWriteFinding(f, w({ beds: 2 }), w({ beds: 2 }), "x").kind, "repeat-write");
  // 保存ボタン: 待って 2 回押すと 2 回目は押せず 1 件。待つ間の 2 件は二重
  assert.equal(repeatWriteFinding(f, w({ beds: 1 }), w({ beds: 2 }), "x").kind, "double-action");
  // 比べの回がそこまで進めなければ、もとの指摘のまま
  assert.equal(repeatWriteFinding(f, undefined, w({ beds: 2 }), "x").kind, "double-action");
});

test("足された行と消えた行。中身の書き換えは両方に出る", () => {
  const before = { stock: [{ id: 1, amount: 5 }], logs: [{ id: 1 }] };
  const after = { stock: [{ amount: 4, id: 1 }, { id: 2, amount: 1 }], logs: [{ id: 1 }] };
  assert.deepEqual(changeOf(before, after), { stock: { added: [{ amount: 4, id: 1 }, { id: 2, amount: 1 }], removed: [{ id: 1, amount: 5 }] } });
  // 欄の順が違うだけの行は、同じ行
  assert.deepEqual(changeOf({ t: [{ a: 1, b: 2 }] }, { t: [{ b: 2, a: 1 }] }), {});
  assert.equal(changeOf(null, after), null);
});

test("対照の 2 回で同じだった欄だけ、中身を比べる", () => {
  const row = (id, amount, at = "2026-12-13 10:00:01") => ({ id, amount, at, note: "x" });
  const change = (...rows) => ({ stock: { added: rows, removed: [row("u0", 5)] } });
  // ID は 2 回で違うので外れる。日時は同じ値でも外れる
  const stable = stableKeys(change(row("u1", 4)), change(row("u2", 4)));
  assert.deepEqual(stable, { stock: { added: ["amount", "note"], removed: ["amount", "id", "note"] } });
  assert.equal(contentDiff(change(row("u1", 4)), change(row("u3", 4, "2026-12-13 10:05:00")), stable), null);
  assert.match(contentDiff(change(row("u1", 4)), change(row("u3", 3)), stable), /stock の足された行.*amount: 対照 4、試した回 3/);
  // 変わった行の数が違えば、中身は比べない（数の違いとして別に見る）
  assert.equal(contentDiff(change(row("u1", 4)), change(row("u3", 3), row("u4", 1)), stable), null);
});

test("行の数が同じで中身が違えば、二重や移ったときの違いとして指摘する", () => {
  const w = (amount) => ({ delta: {}, change: { stock: { added: [{ id: 1, amount }], removed: [{ id: 1, amount: 5 }] } } });
  const stable = stableKeys(w(4).change, w(4).change);
  assert.equal(writeFinding("double-action", w(4), w(4), "x", stable), null);
  // 数を 2 回引いた
  assert.match(writeFinding("double-action", w(4), w(3), "x", stable).detail, /書いた中身が 1 回のときと違う.*amount/);
  assert.match(writeFinding("navigate-away", w(4), w(3), "x", stable).detail, /書いた中身が移らないときと違う/);
  assert.equal(writeFinding("navigate-away", w(4), w(3), "x", stable).kind, "write-mismatch");
  // 書き換えが届かなかった
  assert.equal(writeFinding("navigate-away", w(4), { delta: {}, change: {} }, "x", stable).kind, "write-lost");
  // 行の数が違う指摘は確かめ直さない。行の数が同じで中身だけ違う指摘は、確かめ直す印が付く
  assert.equal(writeFinding("navigate-away", w(4), w(3), "x", stable).soft, true);
  const more = { delta: { stock: 1 }, change: { stock: { added: [{ id: 1, amount: 4 }, { id: 2, amount: 1 }], removed: [{ id: 1, amount: 5 }] } } };
  assert.equal(writeFinding("double-action", w(4), more, "x", stable).soft, undefined);
});

test("中身だけの違いは、確かめ直してから異常とする", () => {
  const w = (amount) => ({ delta: {}, change: { stock: { added: [{ id: 1, amount }], removed: [{ id: 1, amount: 5 }] } } });
  const stable = stableKeys(w(4).change, w(4).change);
  const f = writeFinding("navigate-away", w(4), w(3), "x", stable);
  // くり返し、対照も揺れない
  assert.equal(confirmWriteFinding(f, w(4), w(3), w(4), "x", stable).kind, "write-mismatch");
  // 確かめ直すと違いが出ない（乱数で書く欄が、たまたま違った）
  assert.equal(confirmWriteFinding(f, w(4), w(4), w(4), "x", stable).kind, "data-unsteady");
  // 対照の 3 回目も違う
  assert.match(confirmWriteFinding(f, w(4), w(3), w(2), "x", stable).detail, /対照の 3 回目も 1 回目と違った/);
  // 確かめ直しの回が進めなかった
  assert.equal(confirmWriteFinding(f, w(4), undefined, w(4), "x", stable).kind, "data-unsteady");
});

test("書き換わりの分け方と、対照に出た指摘を除くこと", () => {
  assert.equal(inputChangeKind({ connected: true, before: ["Ready"], after: ["Ready"] }), "input-changed");
  assert.equal(inputChangeKind({ connected: true, before: [], after: ["Amount reset to 1"] }), "input-changed-notified");
  assert.equal(inputChangeKind({ connected: false, before: [], after: [] }), "input-recreated");
  const control = { findings: [{ kind: "console", detail: "x" }] };
  assert.deepEqual(newFindings([{ kind: "console", detail: "x" }, { kind: "exception", detail: "y" }], [control]), [{ kind: "exception", detail: "y" }]);
});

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
let base = "";
let mode = "bug";
// 問い合わせの先。"" は同じ出どころ。別の出どころの版は、同じサーバーを localhost の名前で指す（127.0.0.1 と出どころが違う）
let api = "";
let data = { items: [] };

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

const app = {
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
const RECORD = {
  app: { name: "timing-fixture" },
  driver: "jev",
  goal: "g1",
  run: 1,
  result: "reached",
  steps: [act("tap", "button", "Pick Cheese"), act("type", "spinbutton", "Amount", "2"), act("type", "searchbox", "Search", "Cheese"), act("tap", "button", "Save")],
};

// 形ごとの異常の種類（記録だけの指摘は、コンソールのエラーのように出たり出なかったりするので比べない）
// 作り物のアプリはすぐに返事を返すので、画面が落ち着いたとみるまでの待ちを短くする（既定の 750 ミリ秒では 2 件で 2 分）
const QUIET = 200;

const kindsOf = (results) => Object.fromEntries(Object.entries(results[0].forms).map(([form, f]) => [form, f.findings.filter((x) => KINDS[x.kind] === "break").map((x) => x.kind)]));

test("競り合いの異常を持つ版では、4 つの形がそれぞれ指摘する", { timeout: 180000 }, async (t) => {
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
    lagged: [],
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
  assert.deepEqual(kindsOf(results), { "late-response": [], reversed: [], "double-action": [], "navigate-away": [], lagged: [] });
  // 試す手は、bug の版と同じだけ見つかっている（何も試さずに指摘なし、ではない）。返事を 1 手遅らせる形は、問い合わせのある手の全部
  for (const [form, f] of Object.entries(results[0].forms)) assert.equal(f.tried.length, form === "lagged" ? 2 : 1, form);
});

test("API が別の出どころでも、apiOrigins を出せば同じく指摘する", { timeout: 180000 }, async (t) => {
  if (skip) {
    t.skip(skip);
    return;
  }
  mode = "bug";
  api = base.replace("127.0.0.1", "localhost").replace(/\/$/, "");
  try {
    const results = await runTiming({ ...app, apiOrigins: () => [api] }, {}, [RECORD], { quiet: QUIET });
    assert.equal(results[0].controlError, undefined);
    assert.deepEqual(kindsOf(results), {
      "late-response": ["input-changed"],
      reversed: ["stale-response"],
      "double-action": ["double-action"],
      "navigate-away": ["write-mismatch"],
      lagged: [],
    });
  } finally {
    api = "";
  }
});
