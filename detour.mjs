#!/usr/bin/env node
// detour-test のコマンド。最初の語で、することを選ぶ（src/cli.mjs）。試すアプリの部品（trials/<アプリ>/app.mjs。
// src/app.mjs の決まり）を --app で渡す。
//   node detour.mjs verify fit     --app actual [--runs 5] [--steps 15] [--seed 1] [--checks 30]   道具がアプリに合っているか（下見）
//   node detour.mjs verify goals   --app actual [--goals g1,g2]                                    目的の判定
//   node detour.mjs verify faults  --app actual [--faults reload-data,undo-wrong]                  異常の確かめの感度
//   node detour.mjs scenario       --app actual [--drivers jev,random] [--goals g1,g2] [--steps 15] [--runs 1] [--baseline-runs 回数]
//   node detour.mjs chaos          --app actual [--goals g1,g2] [--steps 15] [--runs 1] [--detour-rate 0.3] [--fault 名前]
//   node detour.mjs fuzz           --app actual [--minutes 10] [--settled-minutes 2] [--segment 40] [--seed 1] [--shrink 20]
//   node detour.mjs replay         --app actual <記録.json> [--goals g2] [--only 1] [--drivers jev] [--fault 名前] [--force]
//   node detour.mjs replay         --app grocy <記録.json> --late [--forms late-response,reversed] [--goals g3] [--all] [--each]
// detour --help（-h）と引数なしは、コマンドの一覧を出す。
// --lang en|ja で出力の言語を選ぶ（なければ環境変数 DETOUR_LANG、それもなければ OS の言語）。
// --app は、trials/ の下のフォルダーの名前か、app.mjs のパス。記録とスクリーンショットは、その app.mjs の隣の runs/ に置く。
// 各コマンドの引数は src/run-*.mjs の頭と README.md。scenario と chaos で Jev を流すときだけ、TYPESAFE_API_KEY が要る。
// scenario と chaos は画面の中身を Jev に送る。道具は中身を選ばないので、何で流すかは使う人が決める（README.ja.md の「送るもの」）。
import { existsSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { checkApp } from "./src/app.mjs";
import { parseArgs, UsageError } from "./src/args.mjs";
import { route } from "./src/cli.mjs";
import { runFaultCheck, faultFindings } from "./src/run-fault-check.mjs";
import { runGoalCheck, judgeFindings } from "./src/run-goal-check.mjs";
import { runReplay } from "./src/run-replay.mjs";
import { runSurvey } from "./src/run-survey.mjs";
import { runExplore } from "./src/run-explore.mjs";
import { readRecords, runTiming, timingBreaks } from "./src/run-timing.mjs";
import { runTrial } from "./src/run-trial.mjs";
import { readTrialRecord, runCompare } from "./src/run-compare.mjs";
import { resumeArgs, resumePlan } from "./src/resume.mjs";
import { resolveLang, setLang, t, takeLang } from "./src/i18n.mjs";

const ROOT = dirname(fileURLToPath(import.meta.url));

// コマンドの行を読み、試すアプリの部品の場所を決める。使い方の誤りは UsageError で止める
function readCommand(argv) {
  // 出力の言語を、ほかの引数を読む前に決める（src/i18n.mjs）
  const { lang: langArg, rest } = takeLang(argv);
  setLang(resolveLang({ arg: langArg }));
  const command = route(rest, parseArgs);
  // compare は記録だけを読むので、アプリの部品は要らない
  if (command.run === "help" || command.run === "compare") {
    return command;
  }
  if (!command.args.app) {
    throw new UsageError(t("cli.noApp"));
  }
  const appFile = command.args.app.endsWith(".mjs") ? resolve(command.args.app) : join(ROOT, "trials", command.args.app, "app.mjs");
  if (!existsSync(appFile)) {
    throw new UsageError(t("cli.appMissing", { appFile }));
  }
  // 止まった試しの続き。記録を読み、続きの並びを作る（src/resume.mjs）。記録の誤りは、アプリを読む前に使い方の誤りで止める
  if ("resume" in command.args) {
    const plan = resumePlan(readTrialRecord(command.file));
    if (!plan) {
      throw new UsageError(t("cli.resumeNoOptions", { file: command.file }));
    }
    const chaos = plan.options.drivers.includes("chaos");
    if (chaos !== (command.run === "chaos")) {
      throw new UsageError(t("cli.resumeCommand", { command: chaos ? "chaos" : "scenario" }));
    }
    return { ...command, appFile, resume: plan };
  }
  return { ...command, appFile };
}

// 使い方の誤りは、スタックを出さずに文 1 行で止める（終了コード 2）。アプリの部品の誤りや、流している途中の例外は、
// 原因を探せるようにスタックを出す
let command;
try {
  command = readCommand(process.argv.slice(2));
} catch (error) {
  if (!(error instanceof UsageError)) {
    throw error;
  }
  console.error(error.message);
  process.exitCode = 2;
}
if (command?.run === "help") {
  // --help は求められた出力なので標準出力に、引数なしは誤りなので標準エラーに出す
  (command.code === 0 ? console.log : console.error)(t("cli.usage"));
  process.exitCode = command.code;
} else if (command?.run === "compare") {
  try {
    runCompare(command.args, command.files);
  } catch (error) {
    if (!(error instanceof UsageError)) {
      throw error;
    }
    console.error(error.message);
    process.exitCode = 2;
  }
} else if (command) {
  await runCommand(command);
}

async function runCommand({ run, args, file, appFile, resume }) {
  const app = checkApp((await import(pathToFileURL(appFile).href)).default);
  const out = join(dirname(appFile), "runs");

  if (resume) {
    const other = resume.kept.find((r) => r.app?.name && r.app.name !== app.name);
    if (other) {
      console.error(t("cli.resumeOtherApp", { recorded: other.app.name, app: app.name }));
      process.exitCode = 2;
    } else if (resume.todo.length === 0) {
      console.log(t("trial.resumeNothing", { file }));
    } else {
      mkdirSync(out, { recursive: true });
      await runTrial(app, { ...resumeArgs(resume.options, resume.lookAround), ...("jobs" in args ? { jobs: args.jobs } : {}) }, { out, kept: resume.kept });
    }
  } else if (run === "scenario" || run === "chaos") {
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
}
