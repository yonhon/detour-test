// アプリの「元に戻す」ボタンを手として押した記録の再生（src/run-replay.mjs から src/detour.mjs の runDetour まで）。
// 作り物のアプリをブラウザーで開く。Chrome が見つからなければ skip に訳が入る（test/explore-fixture.mjs）
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { watchPage } from "../src/invariants.mjs";
import { runReplay } from "../src/run-replay.mjs";
import { browser, skip } from "./explore-fixture.mjs";

// Add で行を 1 つ足す。Undo と Control+z で戻し、Control+y でやり直す。late なら、Undo ボタンの結果は次の Look で保存に届く。
// broken なら、元に戻すたびに余分な行を足す
const html = ({ late, broken }) => `<!DOCTYPE html><html><body>
<h1>Undo</h1><button id="add">Add</button><button id="undo">Undo</button><button id="look">Look</button>
<script>
let rows = [], n = 0, back = [], forward = [];
window.saved = [];
const save = () => { window.saved = rows; };
const step = (from, to) => { if (from.length) { to.push(rows); rows = from.pop(); } };
const undo = () => { step(back, forward); if (${broken}) rows = [...rows, { id: "extra" + (n += 1) }]; };
document.getElementById("add").onclick = () => { back.push(rows); forward = []; rows = [...rows, { id: "r" + (n += 1) }]; save(); };
document.getElementById("undo").onclick = () => { undo(); if (!${late}) save(); };
document.getElementById("look").onclick = save;
addEventListener("keydown", (e) => { if (e.ctrlKey && e.key === "z") { undo(); save(); } if (e.ctrlKey && e.key === "y") { step(forward, back); save(); } });
</script></body></html>`;

const appOf = (options) => ({
  name: "undo-fixture",
  description: "A test page.",
  goals: {},
  async fresh() {
    const context = await browser.newContext();
    const page = await context.newPage();
    const watcher = watchPage(page);
    await page.setContent(html(options));
    return { context, page, watcher };
  },
  ready: async () => {},
  snapshot: (page) => page.evaluate(() => ({ rows: window.saved })),
  undo: { undo: "Control+z", redo: "Control+y" },
  launch: async () => ({ newContext: (o) => browser.newContext(o), close: async () => {} }),
});

// names の手を記録にして再生し、データの指摘の種類を返す。"check" は寄り道「元に戻してやり直す」
async function replayed(names, options = {}) {
  const dir = mkdtempSync(join(tmpdir(), "detour-undo-"));
  try {
    const steps = names.map((name, i) =>
      name === "check"
        ? { step: i + 1, chosen: "press undo, then redo", detour: "undo", outcome: "ok" }
        : { step: i + 1, chosen: `tap button "${name}"`, act: { op: "tap", role: "button", name, ordinal: 0 }, outcome: "ok" },
    );
    const file = join(dir, "record.json");
    writeFileSync(file, JSON.stringify([{ app: { name: "undo-fixture" }, driver: "fuzz", goal: null, run: 1, result: "explored", steps, findings: [] }]));
    const [run] = await runReplay(appOf({ late: false, broken: false, ...options }), { force: true }, file);
    assert.equal(run.result, "not reached", "再生が終わりまで進む");
    return run.findings.map((f) => f.kind).filter((kind) => /^(undo|redo)/.test(kind));
  } finally {
    rmSync(dir, { recursive: true });
  }
}

test("元に戻すボタンのあとの寄り道「元に戻してやり直す」は、undo-wrong にしない", { timeout: 120000 }, async (t) => {
  if (skip) {
    t.skip(skip);
    return;
  }
  const [plain, late] = await Promise.all([replayed(["Add", "Add", "Undo", "check"]), replayed(["Add", "Add", "Undo", "Look", "check"], { late: true })]);
  assert.deepEqual(plain, []);
  assert.deepEqual(late, [], "変更が次の手に数えられても同じ");
});

test("壊れた元に戻すは、ふつうの変更のあとでも、元に戻すボタンのあとに足しても、undo-wrong にする", { timeout: 120000 }, async (t) => {
  if (skip) {
    t.skip(skip);
    return;
  }
  const found = await Promise.all([replayed(["Add", "check"], { broken: true }), replayed(["Add", "Undo", "Add", "check"], { broken: true })]);
  assert.ok(found.every((kinds) => kinds.includes("undo-wrong")), JSON.stringify(found));
});
