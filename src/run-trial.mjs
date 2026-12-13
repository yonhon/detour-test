// 試しの本体。アプリの部品（src/app.mjs）を受け取り、動かし手（jev、random、detour）で目的に向かわせる。
// 画面の読み上げの木から作った要素の表・画面の文・通知を Jev に渡し、2 段の問い（操作、対象）で選ばせる（src/screen.mjs、
// src/decide.mjs）。寄り道つき（detour）は、寄り道を混ぜて壊れないかも確かめる（src/detour.mjs、src/invariants.mjs）。
// コマンドは detour.mjs（README.md の「動かし方」）。
//   --drivers は、流す動かし手（jev、random、detour）。既定は random。--driver は 1 つだけのときの古い書き方
//   detour は、寄り道つきの Jev（--detour の割合、既定 0.3 で寄り道し、壊れないかを確かめる）。
//   どの動かし手でも、例外・コンソールのエラー・5xx は毎手拾う
//   --random-runs は、でたらめの回数（既定は --runs）。でたらめは Jev を呼ばないので、回数を多くして届く割合を見る
//   --fault は、壊れを仕込む差分を当てたときに、起こす壊れ（README.md の「壊れないかを見る」）
//   --latency は、アプリを開いたあとの通信の遅れ（ミリ秒。既定 0）。記録に残し、再生でも同じ遅れで流す
//   （src/browser.mjs の slowNetwork）。裏の読み込みが入れた値を書き換える形（src/act.mjs の入れた値の確かめ）は、
//   次の手が読み込みの返る前に行われたときだけ起きる。手のあとに画面が落ち着くのを待つので、Jev の流れで起こすには、
//   遅れを数秒にする必要がある（2026-12-13、Grocy の Consume で、1 秒の遅れでは起きなかった）
//   jev か detour を流すときだけ、環境変数 TYPESAFE_API_KEY が要る
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { perform } from "./act.mjs";
import { randomOf } from "./random.mjs";
import { appInfo, capabilityNote, goalIdsOf, hasUndo, openFor, snapshotOf } from "./app.mjs";
import { launchFor, slowNetwork } from "./browser.mjs";
import { actionText, actionSpace, chooseWithJev, flatActions } from "./decide.mjs";
import { runDetour, undoRedo } from "./detour.mjs";
import { breakReport, breakTally, diffSnapshots } from "./invariants.mjs";
import { JevError, jevClient } from "./jev.mjs";
import { actOf, masked, shapeHash } from "./replay.mjs";
import { compareTable, summaryLine, tally } from "./report.mjs";
import { screenForChoice, settle } from "./screen.mjs";

const STUCK = 5;

// 寄り道を選ぶ（driver が detour のとき、手の DETOUR の割合）。行うのは src/detour.mjs の runDetour。
//   random: でたらめの手を 1 つ（field_plan の *-goal の寄り道に当たる）
//   reload: 読み直す（窓が開いていないときだけ）
//   undo:   元に戻してやり直す（アプリに元に戻すキーとデータの写しがあり、直前の変更があり、入力欄にいないときだけ）
//   cancel: でたらめに押して、窓が開いたら Escape で閉じる
// 返すのは { kind, choice }（choice は random と cancel のときだけ）
async function pickDetour(app, page, screen, space, lastChange, random) {
  const inInput = await page.evaluate(() => {
    const el = document.activeElement;
    return Boolean(el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable));
  });
  const kinds = ["random"];
  if (!screen.modal) {
    kinds.push("reload");
  }
  if (hasUndo(app) && lastChange && !screen.modal && !inInput) {
    kinds.push("undo");
  }
  if (space.targets.tap.length) {
    kinds.push("cancel");
  }
  const kind = kinds[Math.floor(random() * kinds.length)];
  if (kind === "reload" || kind === "undo") {
    return { kind };
  }
  const targets = kind === "cancel" ? space.targets.tap.map((target) => ({ op: "tap", target })) : flatActions(space);
  return { kind, choice: targets[Math.floor(random() * targets.length)] };
}

// 試しを流す。args は src/args.mjs の parseArgs の形。out は記録とスクリーンショットを置くフォルダー。返すのは回ごとの結果
export async function runTrial(app, args, { out }) {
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
  const FAULT = args.fault; // 壊れを仕込む差分（patches/faults.patch）の壊れの名前。寄り道つき Jev が壊れに行き当たるかを見る
  const DETOUR = Number(args.detour ?? 0.3); // detour の、寄り道の割合（field_plan の *-goal と同じ 3 割）

  const goalIds = goalIdsOf(app, args.goals);
  // 目的ごとの乱数の種。目的の番号が g1 のような形なら、その数（2026-12-12 までの記録と同じ並び）。ほかは並びの順
  const goalSeed = (goalId) => Number(goalId.match(/(\d+)$/)?.[1] ?? goalIds.indexOf(goalId) + 1);

  async function solve(browser, goalId, run, driver, jev) {
    const goal = app.goals[goalId];
    const { context, page, watcher } = await openFor(app, browser, goal, { fault: FAULT });
    const latency = Number(args.latency ?? 0);
    await slowNetwork(page, latency);
    const random = randomOf(SEED * 1000 + run * 100 + goalSeed(goalId));
    const steps = [];
    const history = [];
    const visits = new Map();
    const findings = [];
    const checking = driver === "detour";
    let same = 0;
    let screen = await settle(page);
    const start = screen.hash; // lostness の、最初に訪れた画面（src/report.mjs）
    const startShape = shapeHash(screen.path, screen.tree); // 記録の再生で、始めの画面が同じかを見る（src/replay.mjs）
    // 再生で始めの画面が違ったときに、どの行が違うかを出すため（数字と ID を伏せた木。2026-12-13、ときどき違ったが、
    // 30 回開いても起こせず、違う行が分からなかった）
    const startTree = masked(screen.tree);
    let data = checking ? await snapshotOf(app, page) : null;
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
        // 吹き出しや覆いの後ろの部品と、見えない部品を、候補から外す（src/screen.mjs の screenForChoice）
        screen = await screenForChoice(page);
        const space = actionSpace(screen, goal.values);
        const flat = flatActions(space);
        const blocked = screen.elements.filter((element) => element.covered || element.invisible).length;
        if (checking && random() < DETOUR) {
          // 寄り道は、行き詰まりの数には入れない。Jev には、直前の操作として見せる（画面が変わったわけが分かるように）
          const before = screen.hash;
          const pick = await pickDetour(app, page, screen, space, lastChange, random);
          // 再生できる形（src/replay.mjs）。対象の順番は、選んだ画面の要素の表で数える
          const act = pick.choice ? actOf(pick.choice, screen.elements) : undefined;
          const d = await runDetour(page, app, screen, pick, data, lastChange);
          screen = await settle(page);
          data = d.data;
          lastChange = d.lastChange;
          collect(step, d.findings);
          history.push({ action: `(interruption, not chosen by you) ${d.label}`, result: screen.hash === before ? "nothing changed" : "the screen changed" });
          steps.push({ step, elements: screen.elements.length, actions: flat.length, ...(blocked ? { blocked } : {}), modal: screen.modal, chosen: d.label, ...(act ? { act } : {}), asked: [], detour: pick.kind, outcome: d.outcome, changed: screen.hash !== before, screen: screen.hash, shape: shapeHash(screen.path, screen.tree), statuses: screen.statuses, ...(d.findings.length ? { findings: d.findings.map((f) => f.kind) } : {}) });
          continue;
        }
        let choice;
        if (driver !== "random") {
          try {
            choice = await chooseWithJev(jev, app.description, goal, screen, space, history);
          } catch (error) {
            // Jev の都合で止まった回は、UI の迷いとは分けて数える（結果を jev:種類 にする）
            if (!(error instanceof JevError)) {
              throw error;
            }
            steps.push({ step, elements: screen.elements.length, actions: flat.length, ...(blocked ? { blocked } : {}), modal: screen.modal, chosen: null, asked: [], outcome: `jev:${error.kind}`, error: error.message });
            result = `jev:${error.kind}`;
            break;
          }
        } else {
          const picked = flat[Math.floor(random() * flat.length)];
          choice = { op: picked.op, target: picked.target, asked: [] };
        }
        const record = { step, elements: screen.elements.length, actions: flat.length, ...(blocked ? { blocked } : {}), modal: screen.modal, chosen: actionText(choice), asked: choice.asked, ...(choice.state ? { state: choice.state } : {}) };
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
        record.act = actOf(choice, screen.elements);
        const outcome = await perform(page, screen, choice);
        screen = await settle(page);
        if (checking) {
          const next = await snapshotOf(app, page);
          if (data !== null && next !== null && diffSnapshots(data, next) !== null) {
            lastChange = { label: actionText(choice), before: data, after: next };
          }
          data = next;
        }
        same = screen.hash === before ? same + 1 : 0;
        visits.set(screen.hash, (visits.get(screen.hash) ?? 0) + 1);
        const note = outcome !== "ok" ? `could not do it (${outcome})` : screen.hash === before ? "nothing changed" : "the screen changed";
        history.push({ action: actionText(choice), result: note });
        steps.push({ ...record, outcome, changed: screen.hash !== before, screen: screen.hash, shape: shapeHash(screen.path, screen.tree), statuses: screen.statuses, ...(screen.settled ? {} : { unsettled: true }) });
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
      if (checking && hasUndo(app) && lastChange && !screen.modal) {
        await page.keyboard.press("Escape");
        await settle(page);
        const { findings: found } = await undoRedo(page, app, lastChange);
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
    await page.screenshot({ path: join(out, `${driver}-${goalId}-run${run}.png`), timeout: 10000 }).catch(() => {});
    await context.close();
    return { app: info, driver, goal: goalId, run, result, ...(latency ? { latency } : {}), start, startShape, startTree, steps, findings, ...(endCheck ? { endCheck } : {}), ...(toolError ? { error: toolError } : {}) };
  }

  mkdirSync(out, { recursive: true });
  const jev = DRIVERS.some((driver) => driver !== "random") ? jevClient() : null;
  const browser = await launchFor(app);
  const info = await appInfo(app);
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
            r = { app: info, driver, goal: goalId, run, result: "tool-error", error: error.message.split("\n")[0], steps: [], findings: [] };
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
    const note = DRIVERS.includes("detour") ? capabilityNote(app) : null;
    if (note) {
      console.log(note);
    }
    await browser.close();
    const file = join(out, `${DRIVERS.join("+")}-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
    writeFileSync(file, JSON.stringify(results, null, 1));
    console.log(`記録: ${file}`);
    if (jev) {
      const spent = jev.spent();
      console.log(`Jev: ${spent.calls} 回、入力 ${spent.inputTokens} トークン、$${spent.usd.toFixed(4)}`);
    }
  }
  return results;
}
