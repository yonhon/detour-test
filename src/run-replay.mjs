// 記録の再生の本体（部品は src/replay.mjs）。src/run-trial.mjs の記録（runs/*.json）の回を、Jev もでたらめも呼ばずに、
// 同じ手でくり返す。迷いや異常を見つけた回を費用なしで起こし直すのと、アプリや道具を直したあとに同じ手で確かめるのに使う。
// コマンドは replay <記録.json>（detour.mjs。README.ja.md の「記録を再生する」）。Jev を呼ばないので、キーは要らない。
//   --goals、--only（回の番号）、--drivers で、再生する回を絞る（既定は全部）
//   --fault は、不具合を仕込む差分の不具合。記録した回と同じものを渡す
//   --latency は、通信の遅れ（ミリ秒）。既定は、記録した回の遅れ
//   --jobs は、同時に再生する回の数（既定 1）
//   --force は、始めの画面の形（数字と ID を伏せた画面のハッシュ）が記録と違っても再生する
// 寄り道つきの回（detour）は、寄り道の確かめ（src/detour.mjs）も同じ手順でくり返し、指摘の種類を記録と比べる。
// 別のアプリの記録は再生しない。アプリの版が記録と違えば知らせる。
import { readFileSync } from "node:fs";
import { perform } from "./act.mjs";
import { appInfo, hasUndo, openFor, snapshotOf } from "./app.mjs";
import { launchFor, slowNetwork } from "./browser.mjs";
import { runDetour, undoRedo } from "./detour.mjs";
import { jobsOf, runPool } from "./pool.mjs";
import { breakReport, breakTally, diffSnapshots } from "./invariants.mjs";
import { appMismatch, choiceOf, currentDrivers, hasActs, masked, replayable, replayLine, reproduced, shapeHash, startDiff } from "./replay.mjs";
import { trackRequests } from "./requests.mjs";
import { screenAfter, settle } from "./screen.mjs";
import { milestoneTracker } from "./milestones.mjs";
import { milestoneTable } from "./report.mjs";
import { t } from "./i18n.mjs";

async function replay(app, args, browser, run) {
  const goal = app.goals[run.goal];
  const { context, page, watcher } = await openFor(app, browser, goal, { fault: args.fault, data: run.startData });
  // 記録した回と同じ通信の遅れで流す（--latency で変えられる）
  await slowNetwork(page, Number(args.latency ?? run.latency ?? 0));
  trackRequests(page);
  // 寄り道つきの回（detour と、広く探す回の確かめる区切り）は、寄り道の確かめもくり返す
  const checking = run.driver === "chaos" || run.steps.some((step) => step.detour);
  const findings = [];
  const steps = [];
  const collect = (step, found) => findings.push(...found.map((f) => ({ step, ...f })));
  let result;
  let error;
  // 途中の目印（src/milestones.mjs）。記録した回と同じく、始めの画面と、手のあとの画面ごとに調べる。前の記録（目印を足す前）を
  // 再生して、Jev を呼ばずに目印で比べられる。広く探す回（目的なし）は数えない
  const marks = goal ? milestoneTracker(goal) : null;
  try {
    let screen = await settle(page);
    // 始めの画面が違えば、少し待って 2 回まで読み直す（出たばかりの通知などで、ときどき違った。2026-12-13）
    for (let retry = 0; retry < 2 && shapeHash(screen.path, screen.tree) !== run.startShape; retry += 1) {
      await page.waitForTimeout(2000);
      screen = await settle(page);
    }
    if (shapeHash(screen.path, screen.tree) !== run.startShape && !("force" in args)) {
      return { startDiffers: true, startDiff: startDiff(run.startTree, masked(screen.tree)), steps, findings };
    }
    let data = checking ? await snapshotOf(app, page) : null;
    let lastChange = null;
    await marks?.update(0, page);
    for (const recorded of run.steps.filter(replayable)) {
      collect(recorded.step - 1, watcher.drain());
      // 記録したときと同じく、マウスを隅へよけてから読む（マウスが載ると出る部品で、要素の表が変わる）
      screen = await screenAfter(page, screen);
      const choice = recorded.act ? choiceOf(recorded.act, screen.elements) : null;
      if (recorded.act && !choice) {
        const { role, name, ordinal } = recorded.act;
        steps.push({ step: recorded.step, missing: t("timing.run.nth", { role, name: JSON.stringify(name ?? ""), n: ordinal + 1 }) });
        break;
      }
      if (recorded.detour) {
        const d = await runDetour(page, app, screen, { kind: recorded.detour, choice }, data, lastChange);
        screen = await settle(page);
        data = d.data;
        lastChange = d.lastChange;
        collect(recorded.step, d.findings);
        steps.push({ step: recorded.step, outcome: d.outcome, shape: shapeHash(screen.path, screen.tree) });
        await marks?.update(recorded.step, page);
        continue;
      }
      const outcome = await perform(page, screen, choice);
      screen = await settle(page);
      if (checking) {
        const next = await snapshotOf(app, page);
        if (data !== null && next !== null && diffSnapshots(data, next) !== null) {
          lastChange = { label: recorded.chosen, before: data, after: next };
        }
        data = next;
      }
      steps.push({ step: recorded.step, outcome, shape: shapeHash(screen.path, screen.tree) });
      await marks?.update(recorded.step, page);
    }
    // 広く探す回（src/run-explore.mjs）は目的を持たない
    result = goal && (await goal.reached(page)) ? "reached" : "not reached";
    // 記録した回が終わりに元に戻してやり直したなら、同じく行う（src/run-trial.mjs の endCheck）
    if (run.endCheck && hasUndo(app) && lastChange && !screen.modal) {
      await page.keyboard.press("Escape");
      await settle(page);
      collect(run.steps.length + 1, (await undoRedo(page, app, lastChange)).findings);
    }
  } catch (e) {
    error = e.message.split("\n")[0];
  } finally {
    collect(run.steps.length, watcher.drain());
    await context.close();
  }
  const milestones = marks?.result();
  return { result, steps, findings, ...(milestones ? { milestones } : {}), ...(error ? { error } : {}) };
}

// file の記録を再生する。args は src/args.mjs の parseArgs の形。返すのは再生した回ごとの結果
export async function runReplay(app, args, file) {
  const only = (key) => (args[key] ? new Set(String(args[key]).split(",")) : null);
  const goals = only("goals");
  const runNumbers = only("only");
  const drivers = only("drivers");
  const records = currentDrivers(JSON.parse(readFileSync(file, "utf8"))).filter(
    (r) => (!goals || goals.has(r.goal)) && (!runNumbers || runNumbers.has(String(r.run))) && (!drivers || drivers.has(r.driver)),
  );
  const browser = await launchFor(app);
    const info = await appInfo(app);
  let replayed;
  let same = 0;
  try {
    const results = await runPool(records, jobsOf(args), async (run) => {
      const mismatch = appMismatch(run, info);
        if (mismatch?.skip) {
          console.log(`${t("replay.head", { driver: run.driver, goal: run.goal, run: run.run })}: ${mismatch.skip}`);
          return null;
        }
        if (mismatch?.warn) {
          console.log(`${t("replay.head", { driver: run.driver, goal: run.goal, run: run.run })}: ${mismatch.warn}`);
        }
        if (!hasActs(run)) {
        console.log(`${t("replay.head", { driver: run.driver, goal: run.goal, run: run.run })}: ${t("replay.noActs")}`);
        return null;
      }
      if (run.carried && !run.startData) {
        console.log(`${t("replay.head", { driver: run.driver, goal: run.goal ?? "-", run: run.run })}: ${t("replay.carried")}`);
      }
      const r = await replay(app, args, browser, run);
      console.log(replayLine(run, r));
      if (reproduced(run, r)) {
        same += 1;
      }
      return { ...run, result: r.result ?? "tool-error", findings: r.findings, milestones: r.milestones };
    });
    replayed = results.filter(Boolean);
  } finally {
    await browser.close();
  }
  console.log(`\n${t("replay.total", { same, total: replayed.length })}`);
  const marked = milestoneTable(replayed);
  if (marked) {
    console.log(`\n${marked}`);
  }
  if (replayed.some((r) => r.findings.length)) {
    console.log(`\n${breakTally(replayed)}\n${breakReport(replayed)}`);
  }
  return replayed;
}
