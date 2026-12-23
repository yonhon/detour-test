// 回を同時に流す部品（src/pool.mjs）のテスト
import assert from "node:assert/strict";
import { test } from "node:test";
import { jobsOf, runPool } from "../src/pool.mjs";

const tick = () => new Promise((resolve) => setImmediate(resolve));

test("同時に流すのは jobs 個まで。結果は、終わった順ではなく元の順に返す", async () => {
  let now = 0;
  let most = 0;
  const finished = [];
  const results = await runPool([5, 1, 3, 1, 2], 2, async (n, index) => {
    now += 1;
    most = Math.max(most, now);
    for (let i = 0; i < n; i += 1) await tick();
    now -= 1;
    finished.push(index);
    return `${index}:${n}`;
  });
  assert.equal(most, 2);
  assert.notDeepEqual(finished, [0, 1, 2, 3, 4]);
  assert.deepEqual(results, ["0:5", "1:1", "2:3", "3:1", "4:2"]);
  assert.deepEqual(await runPool([], 4, async () => 1), []);
});

test("既定の 1 では、前のものが終わってから次を始める", async () => {
  const log = [];
  await runPool(["a", "b"], jobsOf({}), async (x) => {
    log.push(`${x} start`);
    await tick();
    log.push(`${x} end`);
  });
  assert.deepEqual(log, ["a start", "a end", "b start", "b end"]);
  assert.equal(jobsOf({ jobs: "4" }), 4);
});

test("止めると新しいものは始めず、始めたものは終わりまで流す", async () => {
  let stopped = false;
  const ended = [];
  const results = await runPool([0, 1, 2, 3], 2, async (n) => {
    if (n === 0) stopped = true;
    for (let i = 0; i < 3; i += 1) await tick();
    ended.push(n);
    return n;
  }, { stop: () => stopped });
  // 0 を始めたところで止まるので、2 つ目は始めない
  assert.deepEqual(ended, [0]);
  assert.deepEqual(results, [0, undefined, undefined, undefined]);
});

test("誤りが出たら新しいものは始めず、始めたものを待ってから最初の誤りを投げる", async () => {
  const ended = [];
  await assert.rejects(
    runPool([0, 1, 2], 2, async (n) => {
      if (n === 0) throw new Error("first");
      for (let i = 0; i < 3; i += 1) await tick();
      ended.push(n);
    }),
    /first/,
  );
  assert.deepEqual(ended, [1]);
});
