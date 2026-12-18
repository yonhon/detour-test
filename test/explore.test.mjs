// 広く探す（src/explore.mjs、src/run-explore.mjs）のテスト。決め事は画面なしで、全体は手元に立てた作り物のアプリで見る。
// アプリは、「Next」で履歴を足したあとにブラウザーの戻るを押すと例外を投げ、「Save」で POST を送る。Chrome を起動するので、
// playwright-core か Chrome が見つからなければ飛ばす
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, before, test } from "node:test";
import { launch } from "../src/browser.mjs";
import { EDGE_VALUES, isWrite, markNovel, newMemo, pickAction, pickValueFor, shrink, signatureOf, STREAK, trimToNovel, valuePool, writeKey } from "../src/explore.mjs";
import { watchPage } from "../src/invariants.mjs";
import { randomOf } from "../src/random.mjs";
import { actOf, choiceOf } from "../src/replay.mjs";
import { runExplore } from "../src/run-explore.mjs";
import { pickRuns } from "../src/run-timing.mjs";

const element = (index, role, name, operations) => ({ index, role, name, operations });

test("手は、戻る・進むを行き先があるときだけ選び、打つ値は目的の値と境目の値とでたらめな文字から選ぶ", () => {
  const screen = { elements: [element("e1", "button", "Save", ["tap"]), element("e2", "textbox", "Name", ["tap", "type", "submit"]), element("e3", "button", "Gone", [])] };
  const pool = ["Cheese", "2026-11-09"];
  const ops = {};
  const values = new Set();
  const random = randomOf(7);
  for (let i = 0; i < 3000; i += 1) {
    const nav = { back: i % 2 === 0, forward: false };
    const choice = pickAction(random, screen, nav, pool);
    ops[choice.op] = (ops[choice.op] ?? 0) + 1;
    // 押せない部品（operations が空）は選ばない
    assert.notEqual(choice.target?.element.name, "Gone");
    if (choice.op === "back") assert.ok(nav.back);
    if (choice.target?.value !== undefined) values.add(choice.target.value);
  }
  assert.equal(ops.forward, undefined);
  assert.ok(ops.back > 30 && ops.escape > 30 && ops.enter > 30 && ops.tap > 500 && ops.type > 500 && ops.submit > 50, JSON.stringify(ops));
  assert.ok(values.has("Cheese") && values.has("2026-11-09") && values.has(EDGE_VALUES[0]));
  assert.ok([...values].some((v) => !pool.includes(v) && !EDGE_VALUES.includes(v)), "でたらめな文字もある");
  // 押せる部品がなければ、戻るか、何もしない
  assert.deepEqual(pickAction(() => 0.9, { elements: [] }, { back: true }, []), { op: "back" });
  assert.equal(pickAction(() => 0.9, { elements: [] }, { back: false }, []), null);
});

// 選んだ回数だけを写した覚え（前に打った欄は持たない）
const newMemoWith = (memo) => ({ used: new Map(memo.used), last: null });

test("覚えを渡すと、選んだ回数の少ない部品を選びやすく、前に打った欄には続けて足して打つ", () => {
  // 押してばかりの 9 個の部品と、まだ押していない 1 個の切り替え（名前の数字は伏せて数えるので、名前は文字で分ける）
  const buttons = Array.from({ length: 9 }, (_, i) => element(`e${i + 1}`, "button", `Row ${"ABCDEFGHI"[i]}`, ["tap"]));
  const screen = { path: "/#master/crops", elements: [...buttons, element("e10", "tab", "Days", ["tap"])] };
  const memo = newMemo();
  const random = randomOf(3);
  for (let i = 0; i < 900; i += 1) {
    pickAction(random, { ...screen, elements: buttons }, { back: false }, [], memo);
  }
  let tabs = 0;
  for (let i = 0; i < 100; i += 1) {
    const choice = pickAction(random, screen, { back: false }, [], newMemoWith(memo));
    if (choice.target?.element.name === "Days") tabs += 1;
  }
  // 同じ重みなら 1/10。回数の重みをかける半分の手では、選んだ回数が 100 回ほどの部品より 10 倍ほど重く、半分ほどが切り替え
  assert.ok(tabs > 15 && tabs < 45, `tabs=${tabs}`);

  // 前の手で打った欄が画面にあれば、STREAK の割合で同じ欄に足して打つ
  const field = element("e1", "spinbutton", "", ["tap", "type"]);
  const form = { path: "/#master/work-days", elements: [field, ...buttons] };
  let streaks = 0;
  let typed = 0;
  const memo2 = newMemo();
  for (let i = 0; i < 2000; i += 1) {
    const typedBefore = memo2.last !== null;
    const choice = pickAction(random, form, { back: false }, [], memo2);
    if (typedBefore) {
      typed += 1;
      if (choice.target?.element === field && choice.target.append) streaks += 1;
    }
  }
  assert.ok(streaks / typed > STREAK - 0.1 && streaks / typed < STREAK + 0.25, `${streaks}/${typed}`);
  // 覚えを渡さなければ、続けて打たない（last を持たない）
  assert.equal(pickAction(() => 0.99, form, { back: false }, []).op, "tap");
});

test("打つ値は欄の種類に合わせる。数の欄には主に数字、日付の欄には主に日付", () => {
  const pool = ["Cheese", "2026-11-09", "3"];
  const random = randomOf(11);
  const many = (element) => Array.from({ length: 2000 }, () => pickValueFor(random, element, pool));
  const numbers = many({ role: "spinbutton", name: "Days" });
  const numeric = numbers.filter((v) => /^-?\d+(\.\d+)?$/.test(v));
  assert.equal(numeric.length, numbers.length, "数の欄には数だけを打つ");
  assert.ok(numbers.some((v) => v.length === 5) && numbers.includes("99999999") && numbers.includes("3"));
  const dates = many({ role: "textbox", name: "開始日", value: "2026-12-01" });
  const share = dates.filter((v) => /^\d{4}-\d{2}-\d{2}$/.test(v)).length / dates.length;
  assert.ok(share > 0.55, `日付の欄は主に日付（${share}）`);
  assert.ok(dates.some((v) => v !== "2026-11-09" && v.startsWith("2026-1")), "今の値の前後の日");
  assert.ok(dates.includes("2026-02-30"));
  // ほかの欄は今までどおり
  assert.ok(many({ role: "textbox", name: "Note" }).includes("Cheese"));
});

test("目的の値を重ねずに集め、書き込みの問い合わせを見分ける", () => {
  assert.deepEqual(valuePool({ goals: { a: { values: ["x", "y"] }, b: { values: ["y", "z"] }, c: {} } }), ["x", "y", "z"]);
  assert.ok(isWrite("POST") && isWrite("patch") && !isWrite("GET") && !isWrite("OPTIONS"));
});

test("戻る・進むの手は、対象なしで記録して再生する", () => {
  assert.deepEqual(actOf({ op: "back" }, []), { op: "back" });
  assert.deepEqual(choiceOf({ op: "forward" }, []), { op: "forward" });
});

test("それまでの区切りに出ていない書き込みの手に印を付け、その手までに切る", () => {
  const act = (name) => ({ op: "tap", role: "button", name });
  const seen = new Set();
  const first = [{ act: act("Save 12"), chosen: "save", writes: 1 }, { act: act("Open"), chosen: "open" }];
  assert.deepEqual(markNovel(first, seen), ["save"]);
  // 名前の数字だけが違う部品は、同じ書き込み。寄り道の手は数えない
  const second = [{ act: act("Save 8"), chosen: "save", writes: 1 }, { act: act("Delete"), chosen: "delete", writes: 2 }, { act: act("Open"), chosen: "open" }, { act: act("Undo"), chosen: "undo", writes: 1, detour: "cancel" }];
  assert.deepEqual(markNovel(second, seen), ["delete"]);
  assert.equal(seen.has(writeKey(act("Save 99"))), true);
  assert.deepEqual(trimToNovel({ steps: second }).steps.map((s) => s.chosen), ["save", "delete"]);
  assert.equal(trimToNovel({ steps: [{ chosen: "x" }] }), null);
});

test("replay --late は、新しい書き込みのある区切りだけを、その手までに切って使う", () => {
  const act = (name, extra = {}) => ({ act: { op: "tap", role: "button", name, ordinal: 0 }, chosen: name, ...extra });
  const run = (n, steps, extra = {}) => ({ driver: "fuzz", goal: null, run: n, result: "explored", steps, ...extra });
  const records = [
    run(1, [act("Open"), act("Save", { writes: 1, novelWrite: true }), act("Close")], { novel: ["Save"] }),
    run(2, [act("Open"), act("Close")]),
    run(3, [act("Open"), act("Save", { writes: 1 }), act("Delete", { detour: "cancel" })], { checked: true }),
  ];
  const { use, skipped } = pickRuns(records, {}, { name: "x" });
  assert.deepEqual(use.map((r) => [r.run, r.steps.map((s) => s.chosen)]), [[1, ["Open", "Save"]]]);
  assert.match(skipped.join("\n"), /fuzz - run2: 新しい書き込みの手がない区切り/);
  assert.match(skipped.join("\n"), /fuzz - run3: 寄り道つきの回は使わない/);
  // --all なら、書き込みのない区切りも、切らずに使う
  assert.deepEqual(pickRuns(records, { all: undefined }, { name: "x" }).use.map((r) => [r.run, r.steps.length]), [[1, 3], [2, 2]]);
});

test("手の並びを、異常が出るのに要る手だけに縮める", async () => {
  const items = Array.from({ length: 30 }, (_, i) => i);
  let calls = 0;
  const { items: left, tries } = await shrink(items, async (list) => {
    calls += 1;
    return list.includes(4) && list.includes(21);
  }, 100);
  assert.deepEqual(left, [4, 21]);
  assert.equal(tries, calls);
  // 試す回数の上限で止まる
  assert.equal((await shrink(items, async () => false, 5)).tries, 5);
  assert.equal(signatureOf({ kind: "exception", detail: "x is 12 at id 3f2a1b2c-0000-4000-8000-000000000000\nmore" }), "exception: x is # at id <id>");
});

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
function fixtureApp(path, text) {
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

test("戻るで起きる例外を見つけて縮め、書き込みの手に印を付ける", { timeout: 300000 }, async (t) => {
  if (skip) {
    t.skip(skip);
    return;
  }
  const app = fixtureApp("", "Save a note.");
  // 速い区切りを 1 つ挟む（速い 40、ふつう 40、速い 40、確かめる 40）
  const { runs, breaks } = await runExplore(app, { minutes: 5, steps: 80, "settled-minutes": 5, "settled-steps": 80, segment: 40, "fast-segment": 40, quiet: 100, shrink: 20 });
  assert.ok(breaks.some((f) => f.kind === "exception" && /popped back/.test(f.detail)), "戻るの例外を見つける");
  const segments = runs.filter((r) => typeof r.run === "number");
  assert.ok(segments.some((r) => r.steps.some((s) => s.act?.op === "back")), "戻るを押す");
  assert.ok(segments.some((r) => r.novel?.length), "書き込みの手に印を付ける");
  assert.deepEqual(segments.map((r) => (r.fast ? "fast" : r.checked ? "checked" : "plain")), ["fast", "fast", "plain", "checked"]);
  // 速い区切りには、新しい書き込みの印を付けない（replay --late の道筋にしない）
  assert.ok(segments.filter((r) => r.fast).every((r) => !r.novel));
  const small = runs.find((r) => r.shrunk && /popped back/.test(r.shrunk.finding));
  assert.ok(small, "縮めた回がある");
  // 要る手は「Next を押す」と「戻る」。速さに関わらず出る
  const ops = small.steps.map((s) => (s.act.op === "back" ? "back" : `${s.act.op} ${s.act.name}`));
  assert.ok(ops.includes("tap Next") && ops.at(-1) === "back", ops.join(" / "));
  assert.ok(small.steps.length <= 3, ops.join(" / "));
  assert.equal(small.shrunk.humanPace, true);
});

test("速い区切りの異常を、人の速さ・返事の遅れ・速いときだけに分ける", { timeout: 600000 }, async (t) => {
  if (skip) {
    t.skip(skip);
    return;
  }
  // 速い区切りだけ（ふつうの区切りは 0 手）
  const { runs } = await runExplore(fixtureApp("races", "Use the data."), { minutes: 5, steps: 600, "settled-minutes": 0, "fast-segment": 150, shrink: 12 });
  const verdict = (pattern) => runs.find((r) => r.shrunk && pattern.test(r.shrunk.finding))?.shrunk;
  const lagged = verdict(/items/);
  assert.ok(lagged, "返事の前に Use を押す例外を縮めた");
  assert.equal(lagged.pace, "fast");
  assert.equal(lagged.humanPace, false);
  assert.ok(lagged.timing.includes("lagged"), JSON.stringify(lagged));
  const local = verdict(/finished before ready/);
  assert.ok(local, "Start のすぐあとに Finish を押す例外を縮めた");
  assert.equal(local.humanPace, false);
  assert.deepEqual(local.timing, []);
  assert.match(local.timingNote, /通信がなく|replay --late でも出ない/);
});

test("速い区切りでデータを持ち越し、積み重なって起きる異常を、区切りの始めのデータから縮める", { timeout: 300000 }, async (t) => {
  if (skip) {
    t.skip(skip);
    return;
  }
  // dump を持つアプリ（localStorage の数を持ち越す）
  const app = {
    ...fixtureApp("accum", "Show the count."),
    async fresh(_, { data } = {}) {
      const context = await browser.newContext();
      const page = await context.newPage();
      const watcher = watchPage(page);
      await page.goto(base + "accum");
      await page.evaluate((value) => (value === null ? localStorage.clear() : localStorage.setItem("count", value)), data ?? null);
      await page.reload();
      return { context, page, watcher };
    },
    dump: (page) => page.evaluate(() => localStorage.getItem("count") ?? "0"),
  };
  const options = { minutes: 5, steps: 120, "settled-minutes": 0, "fast-segment": 8, shrink: 10 };
  const { runs, breaks } = await runExplore(app, options);
  assert.ok(breaks.some((f) => /too many/.test(f.detail)), "持ち越すと、数が 12 に届いて例外が出る");
  const segments = runs.filter((r) => typeof r.run === "number");
  // 前の区切りに異常がなければ持ち越し、異常が出たら初めに戻す
  const broke = (r) => r.findings.some((f) => /too many/.test(f.detail));
  segments.slice(1).forEach((r, i) => assert.equal(Boolean(r.startData || r.carried), !broke(segments[i]), `区切り ${r.run}`));
  assert.ok(segments.every((r) => !r.startData || r.findings.some((f) => /too many/.test(f.detail))), "始めのデータは、異常の出た区切りにだけ残す");
  const small = runs.find((r) => r.shrunk && /too many/.test(r.shrunk.finding));
  assert.ok(small, "縮めた");
  assert.ok(Number(small.startData) >= 11, `縮めた回も、区切りの始めのデータで開く（${small.startData}）`);
  assert.ok(small.steps.length <= 2, small.steps.map((s) => s.chosen).join(" / "));
  assert.equal(small.shrunk.humanPace, true);
  // 持ち越さなければ届かない
  const reset = await runExplore(app, { ...options, carry: 0 });
  assert.ok(!reset.breaks.some((f) => /too many/.test(f.detail)));
  assert.ok(reset.runs.every((r) => !r.startData && !r.carried));
  // 持ち越したデータで開けなければ、初めのデータで開き直して続け、訳を残す（探索は止めない）
  const broken = { ...app, dump: async () => "unreadable", fresh: async (b, o = {}) => (o.data === "unreadable" ? Promise.reject(new Error("cannot load")) : app.fresh(b, o)) };
  const fallback = await runExplore(broken, { ...options, steps: 24, shrink: 0 });
  const later = fallback.runs.filter((r) => typeof r.run === "number").slice(1);
  assert.ok(later.length >= 2, `区切り ${later.length + 1} 個`);
  assert.ok(later.every((r) => r.carryError === "cannot load" && !r.startData && !r.carried && r.steps.length > 0), JSON.stringify(later.map((r) => [r.carryError, r.steps.length])));
});
