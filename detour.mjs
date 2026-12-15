// detour-test のコマンド。最初の語で、することを選ぶ（src/cli.mjs）。試すアプリの部品（trials/<アプリ>/app.mjs。
// src/app.mjs の決まり）を --app で渡す。
//   node detour.mjs verify fit     --app actual [--runs 5] [--steps 15] [--seed 1] [--checks 30]   道具がアプリに合っているか（下見）
//   node detour.mjs verify goals   --app actual [--goals g1,g2]                                    目的の判定
//   node detour.mjs verify faults  --app actual [--faults reload-data,undo-wrong]                  壊れの確かめの感度
//   node detour.mjs scenario       --app actual [--drivers jev,random] [--goals g1,g2] [--steps 15] [--runs 1] [--baseline-runs 回数]
//   node detour.mjs chaos          --app actual [--goals g1,g2] [--steps 15] [--runs 1] [--detour-rate 0.3] [--fault 名前]
//   node detour.mjs fuzz           --app actual [--minutes 10] [--settled-minutes 2] [--segment 40] [--seed 1] [--shrink 20]
//   node detour.mjs replay         --app actual <記録.json> [--goals g2] [--only 1] [--drivers jev] [--fault 名前] [--force]
//   node detour.mjs replay         --app grocy <記録.json> --late [--forms late-response,reversed] [--goals g3] [--all] [--each]
// 前の書き方（trial、explore、survey、check-goals、check-faults、check-timing）も受け付け、新しい書き方を 1 行知らせる。
// --app は、trials/ の下のフォルダーの名前か、app.mjs のパス。記録とスクリーンショットは、その app.mjs の隣の runs/ に置く。
// 各コマンドの引数は src/run-*.mjs の頭と README.md。scenario と chaos で Jev を流すときだけ、TYPESAFE_API_KEY が要る。
// 送るのは作り物のデータ（デモ、試し用のアカウント、種のデータ）のアプリだけ。本物のデータのアプリやアカウントでは流さない。
import { existsSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { checkApp } from "./src/app.mjs";
import { parseArgs } from "./src/args.mjs";
import { route } from "./src/cli.mjs";
import { runFaultCheck, faultFindings } from "./src/run-fault-check.mjs";
import { runGoalCheck, judgeFindings } from "./src/run-goal-check.mjs";
import { runReplay } from "./src/run-replay.mjs";
import { runSurvey } from "./src/run-survey.mjs";
import { runExplore } from "./src/run-explore.mjs";
import { readRecords, runTiming, timingBreaks } from "./src/run-timing.mjs";
import { runTrial } from "./src/run-trial.mjs";

const ROOT = dirname(fileURLToPath(import.meta.url));

const { run, args, file, notice } = route(process.argv.slice(2), parseArgs);
if (notice) {
  console.log(notice);
}
if (!args.app) {
  throw new Error("試すアプリを --app で渡してください（trials/ の下のフォルダーの名前か、app.mjs のパス）");
}
const appFile = args.app.endsWith(".mjs") ? resolve(args.app) : join(ROOT, "trials", args.app, "app.mjs");
if (!existsSync(appFile)) {
  throw new Error(`アプリの部品がありません: ${appFile}`);
}
const app = checkApp((await import(pathToFileURL(appFile).href)).default);
const out = join(dirname(appFile), "runs");

if (run === "scenario" || run === "chaos" || run === "trial") {
  mkdirSync(out, { recursive: true });
  await runTrial(app, args, { out });
} else if (run === "survey") {
  mkdirSync(out, { recursive: true });
  await runSurvey(app, args, { out });
} else if (run === "replay") {
  await runReplay(app, args, file);
} else if (run === "timing") {
  mkdirSync(out, { recursive: true });
  process.exitCode = timingBreaks(await runTiming(app, args, readRecords(file), { out })).length > 0 ? 1 : 0;
} else if (run === "fuzz") {
  mkdirSync(out, { recursive: true });
  process.exitCode = (await runExplore(app, args, { out })).breaks.length > 0 ? 1 : 0;
} else if (run === "check-goals") {
  process.exitCode = judgeFindings(await runGoalCheck(app, args)).length > 0 ? 1 : 0;
} else {
  process.exitCode = faultFindings(await runFaultCheck(app, args)).length > 0 ? 1 : 0;
}
