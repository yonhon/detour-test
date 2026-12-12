// Actual Budget（手元のクローン）を題材に、画面の読み上げの木から作った要素の表・画面の文・通知を Jev に渡し、
// 2 段の問い（操作、対象）で目的に向かわせる試し。2026-12-12 の最初の試し（候補を 1 問に並べ、木をそのまま渡した。git の履歴の
// trial.cjs）を、src/screen.mjs と src/decide.mjs に置き換えた。
// 送るのは、Actual の「Try the demo」の作り物の家計簿だけ（本物のデータの家計簿では流さない）。
// 前もって Actual を http://localhost:3001 で立ち上げておく（README.md）。
// 実行: node trials/actual/trial.mjs [--drivers jev,random] [--goals g1,g2] [--steps 15] [--runs 1] [--random-runs 回数] [--seed 1]
//   --drivers は、流す動かし手（jev、random、detour）。既定は random。--driver は 1 つだけのときの古い書き方
//   detour は、寄り道つきの Jev（--detour の割合、既定 0.3 で寄り道し、壊れないかを確かめる。src/invariants.mjs）。
//   どの動かし手でも、例外・コンソールのエラー・5xx は毎手拾う
//   --random-runs は、でたらめの回数（既定は --runs）。でたらめは Jev を呼ばないので、回数を多くして届く割合を見る
//   jev か detour を流すときだけ、環境変数 TYPESAFE_API_KEY が要る
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "../../src/args.mjs";
import { actionText, actionSpace, chooseWithJev, flatActions } from "../../src/decide.mjs";
import { JevError, jevClient } from "../../src/jev.mjs";
import { breakReport, breakTally, cancelFindings, diffSnapshots, reloadFindings, undoFindings } from "../../src/invariants.mjs";
import { compareTable, summaryLine, tally } from "../../src/report.mjs";
import { locate, settle } from "../../src/screen.mjs";
import { UNDO, fresh, launch, ready, snapshot } from "./app.mjs";
import { GOALS } from "./goals.mjs";

const APP = "A personal budgeting app in the browser. You only know what the screen shows.";
const OUT = join(dirname(fileURLToPath(import.meta.url)), "runs");
const STUCK = 5;

const args = parseArgs(process.argv.slice(2));
const DRIVERS = (args.drivers ?? args.driver ?? "random").split(",");
for (const driver of DRIVERS) {
  if (driver !== "jev" && driver !== "random" && driver !== "detour") {
    throw new Error(`知らない動かし手です: ${driver}（jev、random、detour）`);
  }
}
const LIMIT = Number(args.steps ?? 15);
const RUNS = Number(args.runs ?? 1);
const RANDOM_RUNS = Number(args["random-runs"] ?? RUNS);
const runsOf = (driver) => (driver === "random" ? RANDOM_RUNS : RUNS);
const SEED = Number(args.seed ?? 1);
const DETOUR = Number(args.detour ?? 0.3); // detour の、寄り道の割合（field_plan の *-goal と同じ 3 割）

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

// 元に戻してやり直し、直前の変更（lastChange）の前と後のデータに戻るかを見る
async function undoRedo(page, lastChange) {
  await page.keyboard.press(UNDO.undo);
  await settle(page);
  const undone = await snapshot(page);
  await page.keyboard.press(UNDO.redo);
  await settle(page);
  const data = await snapshot(page);
  return { findings: undoFindings(lastChange, undone, data), data };
}

// 寄り道（driver が detour のとき、手の DETOUR の割合）。寄り道の種類を選んで行い、確かめの指摘を返す。
//   random: でたらめの手を 1 つ（field_plan の *-goal の寄り道に当たる）
//   reload: 読み直す。データも画面も変わらないか（窓が開いていないときだけ）
//   undo:   元に戻してやり直す。戻すと直前の変更の前、やり直すと後のデータか（直前の変更があり、入力欄にいないときだけ）
//   cancel: でたらめに押して、窓が開いたら Escape で閉じる。データは変わらず、画面は押す前に戻るか
// 返すのは { kind, label, outcome, findings, data, lastChange }。data と lastChange は寄り道のあとのもの
async function detour(page, screen, space, data, lastChange, random) {
  const inInput = await page.evaluate(() => {
    const el = document.activeElement;
    return Boolean(el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable));
  });
  const kinds = ["random"];
  if (!screen.modal) {
    kinds.push("reload");
  }
  if (lastChange && !screen.modal && !inInput) {
    kinds.push("undo");
  }
  if (space.targets.tap.length) {
    kinds.push("cancel");
  }
  const kind = kinds[Math.floor(random() * kinds.length)];
  const before = { data, hash: screen.hash, path: screen.path, tree: screen.tree };
  if (kind === "reload") {
    await page.reload({ waitUntil: "load", timeout: 120000 });
    await ready(page, { timeout: 15000, soft: true });
    const after = await settle(page);
    const afterData = await snapshot(page);
    // 元に戻すの履歴は画面の中にだけあるので、読み直すと消える
    return { kind, label: "reload the page", outcome: "ok", findings: reloadFindings(before, { data: afterData, hash: after.hash, path: after.path, tree: after.tree }), data: afterData, lastChange: null };
  }
  if (kind === "undo") {
    const { findings, data: redone } = await undoRedo(page, lastChange);
    return { kind, label: "press undo, then redo", outcome: "ok", findings, data: redone, lastChange };
  }
  const targets = kind === "cancel" ? space.targets.tap.map((target) => ({ op: "tap", target })) : flatActions(space);
  const choice = targets[Math.floor(random() * targets.length)];
  const label = actionText(choice);
  const outcome = await perform(page, screen, choice);
  let after = await settle(page);
  let findings = [];
  let cancelled = false;
  if (kind === "cancel" && after.modal && !screen.modal) {
    await page.keyboard.press("Escape");
    after = await settle(page);
    cancelled = true;
  }
  const afterData = await snapshot(page);
  if (cancelled) {
    findings = cancelFindings(before, { data: afterData, hash: after.hash, tree: after.tree }, label);
  }
  const changed = data !== null && afterData !== null && diffSnapshots(data, afterData) !== null;
  return {
    kind,
    label: cancelled ? `${label}, then Escape` : label,
    outcome,
    findings,
    data: afterData,
    lastChange: changed ? { label, before: data, after: afterData } : lastChange,
  };
}

async function solve(browser, goalId, run, driver, jev) {
  const goal = GOALS[goalId];
  const { context, page, watcher } = await fresh(browser);
  const random = randomOf(SEED * 1000 + run * 100 + Number(goalId.slice(1)));
  const steps = [];
  const history = [];
  const visits = new Map();
  const findings = [];
  const checking = driver === "detour";
  let same = 0;
  let screen = await settle(page);
  const start = screen.hash; // lostness の、最初に訪れた画面（src/report.mjs）
  let data = checking ? await snapshot(page) : null;
  let lastChange = null; // 直前のデータの変更（元に戻すの確かめに使う）
  let result = "limit";
  const collect = (step, found) => findings.push(...found.map((f) => ({ step, ...f })));
  // 道具の誤り（待ち切れ、読み取りの失敗）は、その回を tool-error にして、そこまでの手の記録と、止まった所を残す
  let toolError;
  let endCheck;
  try {
    for (let step = 1; step <= LIMIT; step += 1) {
      collect(step - 1, watcher.drain());
      if (await goal.reached(page)) {
        result = "reached";
        break;
      }
      const space = actionSpace(screen, goal.values);
      const flat = flatActions(space);
      if (checking && random() < DETOUR) {
        // 寄り道は、行き詰まりの数には入れない。Jev には、直前の操作として見せる（画面が変わったわけが分かるように）
        const before = screen.hash;
        const d = await detour(page, screen, space, data, lastChange, random);
        screen = await settle(page);
        data = d.data;
        lastChange = d.lastChange;
        collect(step, d.findings);
        history.push({ action: `(interruption, not chosen by you) ${d.label}`, result: screen.hash === before ? "nothing changed" : "the screen changed" });
        steps.push({ step, elements: screen.elements.length, actions: flat.length, modal: screen.modal, chosen: d.label, asked: [], detour: d.kind, outcome: d.outcome, changed: screen.hash !== before, screen: screen.hash, statuses: screen.statuses, ...(d.findings.length ? { findings: d.findings.map((f) => f.kind) } : {}) });
        continue;
      }
      let choice;
      if (driver !== "random") {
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
      if (checking) {
        const next = await snapshot(page);
        if (data !== null && next !== null && diffSnapshots(data, next) !== null) {
          lastChange = { label: actionText(choice), before: data, after: next };
        }
        data = next;
      }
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
    // 終わりに、直前のデータの変更を元に戻してやり直す。データが変わるのは目的に届く最後の手が多く、回の途中の寄り道では
    // 元に戻すがほとんど選ばれない（2026-12-12、寄り道 27 回のうち 0 回）。入力欄にいると効かないので、先に Escape で抜ける
    // 手の記録（steps）には入れない（手数や lostness に数えない）。回の記録の endCheck に残す
    if (checking && lastChange && !screen.modal) {
      await page.keyboard.press("Escape");
      await settle(page);
      const { findings: found } = await undoRedo(page, lastChange);
      collect(steps.length + 1, found);
      endCheck = { chosen: `press undo, then redo (${lastChange.label})`, findings: found.map((f) => f.kind) };
    }
  } catch (error) {
    if (error instanceof JevError) {
      throw error;
    }
    result = "tool-error";
    const where = (error.stack ?? "").split("\n").find((line) => /trial\.mjs|src[\\/]/.test(line))?.trim();
    toolError = `${error.message.split("\n")[0]}${where ? ` (${where})` : ""}`;
  }
  collect(steps.length, watcher.drain());
  await page.screenshot({ path: join(OUT, `${driver}-${goalId}-run${run}.png`), timeout: 10000 }).catch(() => {});
  await context.close();
  return { driver, goal: goalId, run, result, start, steps, findings, ...(endCheck ? { endCheck } : {}), ...(toolError ? { error: toolError } : {}) };
}

mkdirSync(OUT, { recursive: true });
const jev = DRIVERS.some((driver) => driver !== "random") ? jevClient() : null;
const browser = await launch();
const results = [];
try {
  for (let run = 1; run <= Math.max(...DRIVERS.map(runsOf)); run += 1) {
    for (const goalId of goalIds) {
      for (const driver of DRIVERS.filter((d) => run <= runsOf(d))) {
        let r;
        try {
          r = await solve(browser, goalId, run, driver, jev);
        } catch (error) {
          // 道具の誤り（待ち切れ、読み取りの失敗）。その回だけ記録して、残りは流す。届いた割合には数えない
          r = { driver, goal: goalId, run, result: "tool-error", error: error.message.split("\n")[0], steps: [], findings: [] };
        }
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
  console.log(`\n${breakTally(results)}\n${breakReport(results)}`);
  await browser.close();
  const file = join(OUT, `${DRIVERS.join("+")}-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  writeFileSync(file, JSON.stringify(results, null, 1));
  console.log(`記録: ${file}`);
  if (jev) {
    const spent = jev.spent();
    console.log(`Jev: ${spent.calls} 回、入力 ${spent.inputTokens} トークン、$${spent.usd.toFixed(4)}`);
  }
}
