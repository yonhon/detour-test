// Actual Budget（手元のクローン）を題材に、画面の読み上げの木から作った要素の表・画面の文・通知を Jev に渡し、
// 2 段の問い（操作、対象）で目的に向かわせる試し。2026-12-12 の最初の試し（候補を 1 問に並べ、木をそのまま渡した。git の履歴の
// trial.cjs）を、src/screen.mjs と src/decide.mjs に置き換えた。
// 送るのは、Actual の「Try the demo」の作り物の家計簿だけ（本物のデータの家計簿では流さない）。
// 前もって Actual を http://localhost:3001 で立ち上げておく（README.md）。
// 実行: node trials/actual/trial.mjs [--driver jev|random] [--goals g1,g2] [--steps 15] [--runs 1] [--seed 1]
//   --driver jev のときだけ、環境変数 TYPESAFE_API_KEY が要る
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "../../src/args.mjs";
import { actionText, actionSpace, chooseWithJev, flatActions } from "../../src/decide.mjs";
import { JevError, jevClient } from "../../src/jev.mjs";
import { locate, settle } from "../../src/screen.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require("C:/Users/kyonh/AppData/Roaming/fnm/node-versions/v24.16.0/installation/node_modules/playwright-core");

const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const APP_URL = "http://localhost:3001";
const APP = "A personal budgeting app in the browser. You only know what the screen shows.";
const OUT = join(dirname(fileURLToPath(import.meta.url)), "runs");
const UNSURE = 0.4;
const STUCK = 5;

const args = parseArgs(process.argv.slice(2));
const DRIVER = args.driver ?? "random";
const LIMIT = Number(args.steps ?? 15);
const RUNS = Number(args.runs ?? 1);
const SEED = Number(args.seed ?? 1);

const bodyTree = (page) => page.locator("body").ariaSnapshot({ timeout: 10000 });

// 目的。text は Jev に渡す文、values は入力欄に入れる候補の値、reached は届いたかの判定
const GOALS = {
  g1: {
    text: "Turn on privacy mode so that amounts are hidden.",
    values: [],
    reached: async (page) => (await page.getByRole("button", { name: "Disable privacy mode" }).count()) > 0,
  },
  g2: {
    text: 'Add a new off-budget account named "Trial Wallet" with a starting balance of 50.',
    values: ["Trial Wallet", "50"],
    reached: async (page) => (await page.getByRole("link", { name: /^Trial Wallet\b/ }).count()) > 0,
  },
  g3: {
    text: 'On the budget page, add a new category group named "Farm".',
    values: ["Farm"],
    reached: async (page) => /"Open budget menu for Farm group"/.test(await bodyTree(page)),
  },
  g4: {
    text: 'On the budget page, rename the category "Gift" to "Gifts".',
    values: ["Gifts"],
    // 名前を入れている途中（入力欄の値）ではなく、表の文字として出ていれば届いた
    reached: async (page) => /^\s*- text:.*\bGifts\b/m.test(await bodyTree(page)),
  },
  g5: {
    text: 'In the account "Capital One Checking", add a new transaction: payee "Farm stand", payment 12.50.',
    values: ["Farm stand", "12.50"],
    // 入力の行（new-transaction）の外に、支払先と金額が合う行があれば届いた。読み上げの木の形は、名前を付ける差分
    // （patches/name-controls.patch）で変わるので、表の data-testid で見る
    reached: (page) =>
      page.evaluate(() =>
        [...document.querySelectorAll('[data-testid="row"]')].some(
          (row) =>
            !row.closest('[data-testid="new-transaction"]') &&
            row.querySelector('[data-testid="payee"]')?.textContent.includes("Farm stand") &&
            row.querySelector('[data-testid="debit"]')?.textContent.includes("12.50")
        )
      ),
  },
};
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

async function fresh(browser) {
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: "en-US", timezoneId: "Asia/Tokyo" });
  const page = await context.newPage();
  await page.goto(APP_URL, { waitUntil: "load", timeout: 120000 });
  await page.getByRole("button", { name: "Try the demo" }).click({ timeout: 60000 });
  // 予算の表が出そろうまで待つ。サイドバーだけの画面（要素 25 個）が 2 秒近く続くことがあり、決まった秒数の待ちでは
  // 表の出る前の画面を読む回があった（2026-12-12 の g1 で 25 個）
  await page.getByRole("button", { name: /^Open budget menu for .+ group$/ }).first().waitFor({ timeout: 60000 });
  return { context, page };
}

async function solve(browser, goalId, run, jev) {
  const goal = GOALS[goalId];
  const { context, page } = await fresh(browser);
  const random = randomOf(SEED * 1000 + run * 100 + Number(goalId.slice(1)));
  const steps = [];
  const history = [];
  const visits = new Map();
  let same = 0;
  let screen = await settle(page);
  let result = "limit";
  for (let step = 1; step <= LIMIT; step += 1) {
    if (await goal.reached(page)) {
      result = "reached";
      break;
    }
    const space = actionSpace(screen, goal.values);
    const flat = flatActions(space);
    let choice;
    if (DRIVER === "jev") {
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
    steps.push({ ...record, outcome, changed: screen.hash !== before, statuses: screen.statuses, ...(screen.settled ? {} : { unsettled: true }) });
    if (same >= STUCK || Math.max(...visits.values()) >= STUCK) {
      result = "stuck";
      break;
    }
  }
  if (result === "limit" && (await goal.reached(page))) {
    result = "reached";
  }
  await page.screenshot({ path: join(OUT, `${DRIVER}-${goalId}-run${run}.png`) });
  await context.close();
  return { goal: goalId, run, result, steps };
}

function summary(r) {
  const count = (pred) => r.steps.filter(pred).length;
  const unsure = count((s) => s.asked.some((a) => a.top[0] && a.top[0].p < UNSURE));
  const sizes = r.steps.map((s) => s.actions);
  if (r.result.startsWith("jev:")) {
    return `${r.goal} run${r.run}: Jev の都合で止まった（${r.result.slice(4)}）、${r.steps.length - 1} 手のあと。${r.steps.at(-1).error}`;
  }
  return [
    `${r.goal} run${r.run}: ${r.result}、${r.steps.length} 手`,
    `手の候補 ${Math.min(...sizes)}〜${Math.max(...sizes)} 個`,
    `画面の変わらない手 ${count((s) => s.changed === false)}`,
    `できなかった手 ${count((s) => s.outcome !== "ok" && s.outcome !== "none" && s.outcome !== "false-done")}`,
    ...(DRIVER === "jev" ? [`合う対象なし ${count((s) => s.outcome === "none")}`, `届く前の done ${count((s) => s.outcome === "false-done")}`, `確率 ${UNSURE} 未満の問いを含む手 ${unsure}`] : []),
  ].join("、");
}

// 結果を、届いた・UI の迷い・アプリの失敗の申告・Jev の都合に分けて数える
function tally(results) {
  const groups = { 届いた: [], "迷い（行き詰まり、上限、blocked）": [], "アプリの失敗の申告（failed）": [], "Jev の都合（迷いに数えない）": [] };
  for (const r of results) {
    const key =
      r.result === "reached" ? "届いた" : r.result === "failed" ? "アプリの失敗の申告（failed）" : r.result.startsWith("jev:") ? "Jev の都合（迷いに数えない）" : "迷い（行き詰まり、上限、blocked）";
    groups[key].push(`${r.goal}#${r.run}${r.result.startsWith("jev:") ? `(${r.result.slice(4)})` : ""}`);
  }
  return Object.entries(groups)
    .map(([name, list]) => `${name}: ${list.length}${list.length ? `（${list.join(" ")}）` : ""}`)
    .join("\n");
}

mkdirSync(OUT, { recursive: true });
const jev = DRIVER === "jev" ? jevClient() : null;
const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const results = [];
try {
  for (let run = 1; run <= RUNS; run += 1) {
    for (const goalId of goalIds) {
      const r = await solve(browser, goalId, run, jev);
      results.push(r);
      console.log(summary(r));
      if (r.result === "jev:rejected") {
        throw new Error("Jev に頼みを断られたので、残りの目的は流しません（キーか頼みの形の誤り）");
      }
    }
  }
} finally {
  console.log(tally(results));
  await browser.close();
  const file = join(OUT, `${DRIVER}-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  writeFileSync(file, JSON.stringify(results, null, 1));
  console.log(`記録: ${file}`);
  if (jev) {
    const spent = jev.spent();
    console.log(`Jev: ${spent.calls} 回、入力 ${spent.inputTokens} トークン、$${spent.usd.toFixed(4)}`);
  }
}
