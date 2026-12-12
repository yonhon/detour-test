// detour-test のコマンド。試すアプリの部品（trials/<アプリ>/app.mjs。src/app.mjs の決まり）を --app で渡す。
//   node detour.mjs trial        --app actual [--drivers jev,random,detour] [--goals g1,g2] [--steps 15] [--runs 1] ...
//   node detour.mjs replay       --app actual <記録.json> [--goals g2] [--runs 1] [--drivers jev] [--fault 名前] [--force]
//   node detour.mjs check-goals  --app actual [--goals g1,g2]
//   node detour.mjs check-faults --app actual [--faults reload-data,undo-wrong]
//   node detour.mjs survey       --app actual [--runs 5] [--steps 15] [--seed 1]
// --app は、trials/ の下のフォルダーの名前か、app.mjs のパス。記録とスクリーンショットは、その app.mjs の隣の runs/ に置く。
// 各コマンドの選び方は src/run-*.mjs の頭と README.md。jev か detour の動かし手を流すときだけ、TYPESAFE_API_KEY が要る。
// 送るのは作り物のデータ（デモ、試し用のアカウント、種のデータ）のアプリだけ。本物のデータのアプリやアカウントでは流さない。
import { existsSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { checkApp } from "./src/app.mjs";
import { parseArgs } from "./src/args.mjs";
import { runFaultCheck, faultFindings } from "./src/run-fault-check.mjs";
import { runGoalCheck, judgeFindings } from "./src/run-goal-check.mjs";
import { runReplay } from "./src/run-replay.mjs";
import { runSurvey } from "./src/run-survey.mjs";
import { runTrial } from "./src/run-trial.mjs";

const ROOT = dirname(fileURLToPath(import.meta.url));
const COMMANDS = ["survey", "trial", "replay", "check-goals", "check-faults"];

const [command, ...rest] = process.argv.slice(2);
if (!COMMANDS.includes(command)) {
  throw new Error(`コマンドを選んでください: ${COMMANDS.join("、")}（node detour.mjs trial --app actual）`);
}
const args = parseArgs(rest);
if (!args.app) {
  throw new Error("試すアプリを --app で渡してください（trials/ の下のフォルダーの名前か、app.mjs のパス）");
}
const appFile = args.app.endsWith(".mjs") ? resolve(args.app) : join(ROOT, "trials", args.app, "app.mjs");
if (!existsSync(appFile)) {
  throw new Error(`アプリの部品がありません: ${appFile}`);
}
const app = checkApp((await import(pathToFileURL(appFile).href)).default);
const out = join(dirname(appFile), "runs");

if (command === "trial" || command === "survey") {
  mkdirSync(out, { recursive: true });
  await (command === "trial" ? runTrial : runSurvey)(app, args, { out });
} else if (command === "replay") {
  const file = rest.find((a) => !a.startsWith("--") && a.endsWith(".json"));
  if (!file) {
    throw new Error("再生する記録（runs/*.json）を渡してください");
  }
  await runReplay(app, args, file);
} else if (command === "check-goals") {
  process.exitCode = judgeFindings(await runGoalCheck(app, args)).length > 0 ? 1 : 0;
} else {
  process.exitCode = faultFindings(await runFaultCheck(app, args)).length > 0 ? 1 : 0;
}
