// 記録の再生（src/replay.mjs）。trial.mjs の記録（runs/*.json）の回を、Jev もでたらめも呼ばずに、同じ手でくり返す。
// 迷いや壊れを見つけた回を費用なしで起こし直すのと、アプリや道具を直したあとに同じ手で確かめるのに使う。
// 前もって Actual を http://localhost:3001 で立ち上げておく（README.md）。Jev を呼ばないので、キーは要らない。
// 実行: node trials/actual/replay.mjs <記録.json> [--goals g1,g2] [--runs 1,2] [--drivers jev,detour] [--fault 名前] [--force]
//   --goals、--runs、--drivers で、再生する回を絞る（既定は全部）
//   --fault は、壊れを仕込む差分（patches/faults.patch）の壊れ。記録した回と同じものを渡す
//   --force は、始めの画面の形（数字と ID を伏せた画面のハッシュ）が記録と違っても再生する
// 寄り道つきの回（detour）は、寄り道の確かめ（src/detour.mjs）も同じ手順でくり返し、指摘の種類を記録と比べる。
import { readFileSync } from "node:fs";
import { parseArgs } from "../../src/args.mjs";
import { perform } from "../../src/act.mjs";
import { runDetour, undoRedo } from "../../src/detour.mjs";
import { breakReport, breakTally, diffSnapshots } from "../../src/invariants.mjs";
import { choiceOf, hasActs, replayable, replayLine, reproduced, shapeHash } from "../../src/replay.mjs";
import { screenForChoice, settle } from "../../src/screen.mjs";
import { ACTUAL, fresh, launch, snapshot } from "./app.mjs";
import { GOALS } from "./goals.mjs";

const args = parseArgs(process.argv.slice(2));
const file = process.argv.slice(2).find((a) => !a.startsWith("--") && a.endsWith(".json"));
if (!file) {
  throw new Error("再生する記録（runs/*.json）を渡してください");
}
const only = (key) => (args[key] ? new Set(String(args[key]).split(",")) : null);
const goals = only("goals");
const runNumbers = only("runs");
const drivers = only("drivers");
const records = JSON.parse(readFileSync(file, "utf8")).filter(
  (r) => (!goals || goals.has(r.goal)) && (!runNumbers || runNumbers.has(String(r.run))) && (!drivers || drivers.has(r.driver)),
);

async function replay(browser, run) {
  const goal = GOALS[run.goal];
  const { context, page, watcher } = await fresh(browser, { fault: args.fault });
  const checking = run.driver === "detour";
  const findings = [];
  const steps = [];
  const collect = (step, found) => findings.push(...found.map((f) => ({ step, ...f })));
  let result;
  let error;
  try {
    let screen = await settle(page);
    if (shapeHash(screen.path, screen.tree) !== run.startShape && !("force" in args)) {
      return { startDiffers: true, steps, findings };
    }
    let data = checking ? await snapshot(page) : null;
    let lastChange = null;
    for (const recorded of run.steps.filter(replayable)) {
      collect(recorded.step - 1, watcher.drain());
      // 記録したときと同じく、マウスを隅へよけてから読む（マウスが載ると出る部品で、要素の表が変わる）
      screen = await screenForChoice(page);
      const choice = recorded.act ? choiceOf(recorded.act, screen.elements) : null;
      if (recorded.act && !choice) {
        const { role, name, ordinal } = recorded.act;
        steps.push({ step: recorded.step, missing: `${role} ${JSON.stringify(name ?? "")} の ${ordinal + 1} 個目` });
        break;
      }
      if (recorded.detour) {
        const d = await runDetour(page, ACTUAL, screen, { kind: recorded.detour, choice }, data, lastChange);
        screen = await settle(page);
        data = d.data;
        lastChange = d.lastChange;
        collect(recorded.step, d.findings);
        steps.push({ step: recorded.step, outcome: d.outcome, shape: shapeHash(screen.path, screen.tree) });
        continue;
      }
      const outcome = await perform(page, screen, choice);
      screen = await settle(page);
      if (checking) {
        const next = await snapshot(page);
        if (data !== null && next !== null && diffSnapshots(data, next) !== null) {
          lastChange = { label: recorded.chosen, before: data, after: next };
        }
        data = next;
      }
      steps.push({ step: recorded.step, outcome, shape: shapeHash(screen.path, screen.tree) });
    }
    result = (await goal.reached(page)) ? "reached" : "not reached";
    // 記録した回が終わりに元に戻してやり直したなら、同じく行う（trial.mjs の endCheck）
    if (run.endCheck && lastChange && !screen.modal) {
      await page.keyboard.press("Escape");
      await settle(page);
      collect(run.steps.length + 1, (await undoRedo(page, ACTUAL, lastChange)).findings);
    }
  } catch (e) {
    error = e.message.split("\n")[0];
  } finally {
    collect(run.steps.length, watcher.drain());
    await context.close();
  }
  return { result, steps, findings, ...(error ? { error } : {}) };
}

const browser = await launch();
const replayed = [];
let same = 0;
try {
  for (const run of records) {
    if (!hasActs(run)) {
      console.log(`再生 ${run.driver} ${run.goal} run${run.run}: 手の形（act）がない記録なので、再生できない（2026-12-12 の結果 12 までの記録）`);
      continue;
    }
    const r = await replay(browser, run);
    replayed.push({ ...run, result: r.result ?? "tool-error", findings: r.findings });
    console.log(replayLine(run, r));
    if (reproduced(run, r)) {
      same += 1;
    }
  }
} finally {
  await browser.close();
}
console.log(`\n記録どおりに起きた回（始めの画面・手の数・届いたか・指摘の種類が同じ）: ${same} / ${replayed.length}`);
if (replayed.some((r) => r.findings.length)) {
  console.log(`\n${breakTally(replayed)}\n${breakReport(replayed)}`);
}
