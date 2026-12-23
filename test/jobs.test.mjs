// 回を同時に流すとき（--jobs）の、試しの本体（src/run-trial.mjs）のテスト。でたらめの動かし手で作り物の画面を流す（Jev は
// 呼ばない）。Chrome を起動するので、playwright-core か Chrome が見つからなければ飛ばす
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { launch } from "../src/browser.mjs";
import { watchPage } from "../src/invariants.mjs";
import { runTrial } from "../src/run-trial.mjs";

const PAGE = `<!DOCTYPE html><html><body><button>Red</button><button>Green</button><button>Blue</button>
<div role="status" id="status"></div>
<script>for (const b of document.querySelectorAll("button")) b.onclick = () => { document.getElementById("status").textContent += b.textContent[0]; };</script>
</body></html>`;

let browser = null;
let skip = false;
before(async () => {
  try {
    browser = await launch();
  } catch (error) {
    skip = `ブラウザーを起動できない: ${error.message.split("\n")[0]}`;
  }
});
// 記録とスクリーンショットを置く一時フォルダー。終わったら消す
const outs = [];
const newOut = () => {
  outs.push(mkdtempSync(join(tmpdir(), "detour-jobs-")));
  return outs.at(-1);
};
after(async () => {
  await browser?.close();
  for (const out of outs) rmSync(out, { recursive: true, force: true });
});

// open は、いま開いている文脈の数の記録。version は版を返す関数
function fixture(version) {
  const open = { now: 0, most: 0 };
  const app = {
    name: "jobs-fixture",
    description: "A test page.",
    goals: Object.fromEntries(["g1", "g2"].map((id) => [id, { text: "Tap a color.", reached: async () => false }])),
    async fresh() {
      open.now += 1;
      open.most = Math.max(open.most, open.now);
      const context = await browser.newContext();
      context.on("close", () => (open.now -= 1));
      const page = await context.newPage();
      const watcher = watchPage(page);
      await page.route("http://fixture.test/", (route) => route.fulfill({ contentType: "text/html", body: PAGE }));
      await page.goto("http://fixture.test/");
      return { context, page, watcher };
    },
    ready: async () => {},
    launch: async () => ({ newContext: (o) => browser.newContext(o), close: async () => {} }),
    version,
  };
  return { app, open };
}
const names = (runs) => runs.map((r) => `${r.goal}#${r.run}`);
const paths = (runs) => runs.map((r) => r.steps.map((s) => [s.chosen, s.screen]));

test("同時に流しても、記録の並びと回ごとの手は、1 つずつ流したときと同じ", async (t) => {
  if (skip) {
    t.skip(skip);
    return;
  }
  const args = { drivers: "random", runs: "2", steps: "3" };
  const one = fixture(() => "v1");
  const single = await runTrial(one.app, args, { out: newOut() });
  assert.equal(one.open.most, 1);
  const many = fixture(() => "v1");
  const out = newOut();
  const parallel = await runTrial(many.app, { ...args, jobs: "3" }, { out });
  assert.equal(many.open.most, 3);
  assert.deepEqual(names(parallel), ["g1#1", "g2#1", "g1#2", "g2#2"]);
  assert.deepEqual(paths(parallel), paths(single));
  assert.ok(paths(single).every((steps) => steps.length > 0));
  const saved = JSON.parse(readFileSync(join(out, readdirSync(out).find((f) => f.endsWith(".json"))), "utf8"));
  assert.deepEqual(names(saved), names(parallel));
  assert.ok(parallel.every((r) => !r.versionChanged && !("jobs" in r.options)));
});

test("途中で版が変わったら、そのとき流れていた回のどれにも印を付け、あとの回には付けない", async (t) => {
  if (skip) {
    t.skip(skip);
    return;
  }
  // 始めに 1 度読み、回が終わるたびに読む。はじめに終わった回で版が変わる
  let reads = 0;
  const { app } = fixture(() => ((reads += 1) === 1 ? "v1" : "v2"));
  const runs = await runTrial(app, { drivers: "random", runs: "2", steps: "2", jobs: "2" }, { out: newOut() });
  const marked = runs.filter((r) => r.versionChanged);
  assert.deepEqual(names(marked), ["g1#1", "g2#1"]);
  assert.ok(marked.every((r) => r.versionChanged.before === "v1" && r.versionChanged.after === "v2"));
});
