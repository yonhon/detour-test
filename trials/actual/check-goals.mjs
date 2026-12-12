// 目的の判定（goals.mjs の reached）を、決まった手順で確かめる。Jev は呼ばない（キーは要らない）。
// 目的ごとに、新しい文脈で手順を 1 つずつ流し、
//   最初の画面で false、届く手順の後に true、惜しい手順の後にどれも false
// になるかを見る（README.md の「目的の判定を確かめる」）。目的を足したとき、判定を直したときに流す。
// 前もって Actual を http://localhost:3001 で立ち上げておく（README.md）。差分は当てなくてよい。
// 実行: node trials/actual/check-goals.mjs [--goals g1,g2]
// 指摘があれば、終了コードを 1 にする。
import { parseArgs } from "../../src/args.mjs";
import { judgeFindings, judgeReport } from "../../src/judge-check.mjs";
import { settle } from "../../src/screen.mjs";
import { fresh, launch } from "./app.mjs";
import { GOALS } from "./goals.mjs";

const args = parseArgs(process.argv.slice(2));
const goalIds = (args.goals ?? Object.keys(GOALS).join(",")).split(",");

const firstLine = (error) => error.message.replace(/\x1b\[[0-9;]*m/g, "").split("\n")[0];

// 新しい文脈で script を流し、[流す前の判定, 流した後の判定] を返す。動かなければ、その段を {error} にする
async function observe(browser, goal, script) {
  const { context, page } = await fresh(browser);
  // 手順の誤りで 30 秒ずつ待たないように、1 つの操作の待ちを短くする
  page.setDefaultTimeout(10000);
  try {
    await settle(page);
    let before;
    try {
      before = await goal.reached(page);
    } catch (error) {
      return [{ error: `判定: ${firstLine(error)}` }, { error: "（最初の判定が動かないので流していない）" }];
    }
    try {
      await script(page);
    } catch (error) {
      return [before, { error: `手順: ${firstLine(error)}` }];
    }
    await settle(page);
    try {
      return [before, await goal.reached(page)];
    } catch (error) {
      return [before, { error: `判定: ${firstLine(error)}` }];
    }
  } finally {
    await context.close();
  }
}

const browser = await launch();
const results = [];
try {
  for (const goalId of goalIds) {
    const goal = GOALS[goalId];
    if (!goal) {
      throw new Error(`知らない目的です: ${goalId}`);
    }
    const [start, reach] = await observe(browser, goal, goal.checks.reach);
    const misses = [];
    for (const [name, script] of Object.entries(goal.checks.misses)) {
      const [, reached] = await observe(browser, goal, script);
      misses.push({ name, reached });
    }
    const result = { goal: goalId, start, reach, misses };
    results.push(result);
    const n = judgeFindings([result]).length;
    console.log(`${goalId}: ${n === 0 ? "ok" : `指摘 ${n} 件`}`);
  }
} finally {
  await browser.close();
}
console.log(`\n${judgeReport(results)}`);
process.exitCode = judgeFindings(results).length > 0 ? 1 : 0;
