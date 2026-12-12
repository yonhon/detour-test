// Actual Budget（手元のクローン）を題材に、画面の読み上げの木から作った要素の表・画面の文・通知を Jev に渡し、
// 2 段の問い（操作、対象）で目的に向かわせる試し。2026-12-12 の最初の試し（候補を 1 問に並べ、木をそのまま渡した。git の履歴の
// trial.cjs）を、src/screen.mjs と src/decide.mjs に置き換えた。
// 送るのは、Actual の「Try the demo」の作り物の家計簿だけ（本物のデータの家計簿では流さない）。
// 前もって Actual を http://localhost:3001 で立ち上げておく（README.md）。
// 実行: node trials/actual/trial.mjs [--drivers jev,random] [--goals g1,g2] [--steps 15] [--runs 1] [--random-runs 回数] [--seed 1]
//   --drivers は、流す動かし手（jev、random）。既定は random。--driver は 1 つだけのときの古い書き方
//   --random-runs は、でたらめの回数（既定は --runs）。でたらめは Jev を呼ばないので、回数を多くして届く割合を見る
//   jev を流すときだけ、環境変数 TYPESAFE_API_KEY が要る
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "../../src/args.mjs";
import { actionText, actionSpace, chooseWithJev, flatActions } from "../../src/decide.mjs";
import { JevError, jevClient } from "../../src/jev.mjs";
import { compareTable, summaryLine, tally } from "../../src/report.mjs";
import { locate, settle } from "../../src/screen.mjs";
import { fresh, launch } from "./app.mjs";
import { GOALS } from "./goals.mjs";

const APP = "A personal budgeting app in the browser. You only know what the screen shows.";
const OUT = join(dirname(fileURLToPath(import.meta.url)), "runs");
const STUCK = 5;

const args = parseArgs(process.argv.slice(2));
const DRIVERS = (args.drivers ?? args.driver ?? "random").split(",");
for (const driver of DRIVERS) {
  if (driver !== "jev" && driver !== "random") {
    throw new Error(`知らない動かし手です: ${driver}（jev か random）`);
  }
}
const LIMIT = Number(args.steps ?? 15);
const RUNS = Number(args.runs ?? 1);
const RANDOM_RUNS = Number(args["random-runs"] ?? RUNS);
const runsOf = (driver) => (driver === "random" ? RANDOM_RUNS : RUNS);
const SEED = Number(args.seed ?? 1);

const goalIds = (args.goals ?? Object.keys(GOALS).join(",")).split(",");

// 種から決まる乱数（mulberry32）
function randomOf(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 手を行う。返すのは "ok"、"tool-miss"（要素を指せなかった。道具の誤り）、"failed: 理由"
async function perform(page, screen, choice) {
  if (choice.op === "escape" || choice.op === "enter") {
    await page.keyboard.press(choice.op === "escape" ? "Escape" : "Enter");
    return "ok";
  }
  const loc = await locate(screen.root, choice.target.element);
  if (!loc) {
    return "tool-miss";
  }
  try {
    if (choice.op === "tap") {
      await loc.click({ timeout: 5000 });
    } else {
      await loc.fill(choice.target.value, { timeout: 5000 });
      if (choice.op === "submit") {
        await loc.press("Enter", { timeout: 5000 });
      }
    }
    return "ok";
  } catch (error) {
    // 待ち切れの理由（ほかの部品が上に重なっている、見えていない、など）は、エラーの詳しい行の最後に出る
    const lines = error.message.replace(/\x1b\[[0-9;]*m/g, "").split("\n").filter((line) => line.trim().startsWith("-"));
    const reason = lines.filter((line) => !/waiting \d+ms|retrying click action|attempting click action|waiting for element to be visible/.test(line)).at(-1) ?? lines.at(-1);
    return `failed: ${error.message.split("\n")[0]}${reason ? ` / ${reason.trim().slice(0, 200)}` : ""}`;
  }
}

async function solve(browser, goalId, run, driver, jev) {
  const goal = GOALS[goalId];
  const { context, page } = await fresh(browser);
  const random = randomOf(SEED * 1000 + run * 100 + Number(goalId.slice(1)));
  const steps = [];
  const history = [];
  const visits = new Map();
  let same = 0;
  let screen = await settle(page);
  const start = screen.hash; // lostness の、最初に訪れた画面（src/report.mjs）
  let result = "limit";
  for (let step = 1; step <= LIMIT; step += 1) {
    if (await goal.reached(page)) {
      result = "reached";
      break;
    }
    const space = actionSpace(screen, goal.values);
    const flat = flatActions(space);
    let choice;
    if (driver === "jev") {
      try {
        choice = await chooseWithJev(jev, APP, goal, screen, space, history);
      } catch (error) {
        // Jev の都合で止まった回は、UI の迷いとは分けて数える（結果を jev:種類 にする）
        if (!(error instanceof JevError)) {
          throw error;
        }
        steps.push({ step, elements: screen.elements.length, actions: flat.length, modal: screen.modal, chosen: null, asked: [], outcome: `jev:${error.kind}`, error: error.message });
        result = `jev:${error.kind}`;
        break;
      }
    } else {
      const picked = flat[Math.floor(random() * flat.length)];
      choice = { op: picked.op, target: picked.target, asked: [] };
    }
    const record = { step, elements: screen.elements.length, actions: flat.length, modal: screen.modal, chosen: actionText(choice), asked: choice.asked, ...(choice.state ? { state: choice.state } : {}) };
    if (choice.terminal === "blocked" || choice.terminal === "failed") {
      steps.push({ ...record, outcome: choice.terminal });
      result = choice.terminal;
      break;
    }
    if (choice.terminal === "done" || choice.none) {
      // 届いていないのに done、または合う対象がない。画面は変えずに、直前の操作の欄に残して続ける
      const note = choice.none ? "no target fit; nothing done" : "claimed done, but the goal is not reached";
      // 画面が変わらない手として、行き詰まりにも数える（数えないと、同じ問いを上限までくり返す。2026-12-12 の g4・g5）
      history.push({ action: actionText(choice), result: note });
      steps.push({ ...record, outcome: choice.none ? "none" : "false-done", changed: false });
      same += 1;
      if (same >= STUCK) {
        result = "stuck";
        break;
      }
      continue;
    }
    const before = screen.hash;
    const outcome = await perform(page, screen, choice);
    screen = await settle(page);
    same = screen.hash === before ? same + 1 : 0;
    visits.set(screen.hash, (visits.get(screen.hash) ?? 0) + 1);
    const note = outcome !== "ok" ? `could not do it (${outcome})` : screen.hash === before ? "nothing changed" : "the screen changed";
    history.push({ action: actionText(choice), result: note });
    steps.push({ ...record, outcome, changed: screen.hash !== before, screen: screen.hash, statuses: screen.statuses, ...(screen.settled ? {} : { unsettled: true }) });
    if (same >= STUCK || Math.max(...visits.values()) >= STUCK) {
      result = "stuck";
      break;
    }
  }
  if (result === "limit" && (await goal.reached(page))) {
    result = "reached";
  }
  await page.screenshot({ path: join(OUT, `${driver}-${goalId}-run${run}.png`) });
  await context.close();
  return { driver, goal: goalId, run, result, start, steps };
}

mkdirSync(OUT, { recursive: true });
const jev = DRIVERS.includes("jev") ? jevClient() : null;
const browser = await launch();
const results = [];
try {
  for (let run = 1; run <= Math.max(...DRIVERS.map(runsOf)); run += 1) {
    for (const goalId of goalIds) {
      for (const driver of DRIVERS.filter((d) => run <= runsOf(d))) {
        const r = await solve(browser, goalId, run, driver, jev);
        results.push(r);
        console.log(summaryLine(r));
        if (r.result === "jev:rejected") {
          throw new Error("Jev に頼みを断られたので、残りの目的は流しません（キーか頼みの形の誤り）");
        }
      }
    }
  }
} finally {
  console.log(tally(results));
  console.log(`\n${compareTable(results)}`);
  await browser.close();
  const file = join(OUT, `${DRIVERS.join("+")}-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  writeFileSync(file, JSON.stringify(results, null, 1));
  console.log(`記録: ${file}`);
  if (jev) {
    const spent = jev.spent();
    console.log(`Jev: ${spent.calls} 回、入力 ${spent.inputTokens} トークン、$${spent.usd.toFixed(4)}`);
  }
}
