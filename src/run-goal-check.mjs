// 目的の判定（アプリの goals の reached）を、決まった手順で確かめる本体。Jev は呼ばない（キーは要らない）。
// 目的ごとに、新しい文脈で手順を 1 つずつ流し、
//   最初の画面で false、届く手順の後に true、惜しい手順の後にどれも false
// になるかを見る（README.ja.md の「目的と判定」）。目的を足したとき、判定を直したときに流す。
// コマンドは verify goals（detour.mjs。前の check-goals）。指摘があれば、コマンドの終了コードを 1 にする。
import { goalIdsOf, openFor } from "./app.mjs";
import { launchFor } from "./browser.mjs";
import { judgeFindings, judgeReport } from "./judge-check.mjs";
import { jobsOf, runPool } from "./pool.mjs";
import { settle } from "./screen.mjs";
import { milestoneState } from "./milestones.mjs";
import { t } from "./i18n.mjs";

const firstLine = (error) => error.message.replace(/\x1b\[[0-9;]*m/g, "").split("\n")[0];

// 目印（src/milestones.mjs）のいまの値。満たせば true、満たさなければ false、判定が動かなければ { error }
const marksOf = async (goal, page) => (await milestoneState(goal, page)).map((state) => (state.error ? { error: state.error } : state.ok));

// 新しい文脈で script を流し、[流す前の判定, 流した後の判定, { start, end }（目印の、流す前と後の値）] を返す。
// 動かなければ、その段を {error} にする
async function observe(app, browser, goal, script) {
  const { context, page } = await openFor(app, browser, goal);
  // 手順の誤りで 30 秒ずつ待たないように、1 つの操作の待ちを短くする
  page.setDefaultTimeout(10000);
  try {
    await settle(page);
    let before;
    const marks = { start: await marksOf(goal, page) };
    try {
      before = await goal.reached(page);
    } catch (error) {
      return [{ error: t("goalCheck.judgeError", { reason: firstLine(error) }) }, { error: t("goalCheck.notRun") }, marks];
    }
    try {
      await script(page);
    } catch (error) {
      return [before, { error: t("goalCheck.stepsError", { reason: firstLine(error) }) }, marks];
    }
    await settle(page);
    marks.end = await marksOf(goal, page);
    try {
      return [before, await goal.reached(page), marks];
    } catch (error) {
      return [before, { error: t("goalCheck.judgeError", { reason: firstLine(error) }) }, marks];
    }
  } finally {
    await context.close();
  }
}

// 判定を確かめる。args は src/args.mjs の parseArgs の形（--goals、--jobs）。返すのは目的ごとの結果（src/judge-check.mjs の形）
export async function runGoalCheck(app, args) {
  const goalIds = goalIdsOf(app, args.goals);
  const browser = await launchFor(app);
  let results;
  try {
    results = await runPool(goalIds, jobsOf(args), async (goalId) => {
      const goal = app.goals[goalId];
      if (!goal.checks) {
        throw new Error(t("goalCheck.noChecks", { goal: goalId }));
      }
      const [start, reach, reachMarks] = await observe(app, browser, goal, goal.checks.reach);
      const misses = [];
      const missMarks = [];
      for (const [name, script] of Object.entries(goal.checks.misses)) {
        const [, reached, marks] = await observe(app, browser, goal, script);
        misses.push({ name, reached });
        missMarks.push({ name, end: marks.end });
      }
      const names = (goal.milestones ?? []).map((m) => m.name);
      const result = { goal: goalId, start, reach, misses, ...(names.length ? { milestones: { names, start: reachMarks.start, reach: reachMarks.end, misses: missMarks } } : {}) };
      const n = judgeFindings([result]).length;
      console.log(`${goalId}: ${n === 0 ? "ok" : t("common.findings", { n })}`);
      return result;
    });
  } finally {
    await browser.close();
  }
  console.log(`\n${judgeReport(results)}`);
  return results;
}

export { judgeFindings };
