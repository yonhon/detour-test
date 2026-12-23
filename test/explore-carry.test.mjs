// 広く探す: 速い区切りのデータの持ち越し（作り物のアプリは test/explore-fixture.mjs）
import assert from "node:assert/strict";
import { test } from "node:test";
import { watchPage } from "../src/invariants.mjs";
import { runExplore } from "../src/run-explore.mjs";
import { base, browser, fixtureApp, skip } from "./explore-fixture.mjs";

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
