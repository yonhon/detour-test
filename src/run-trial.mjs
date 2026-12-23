// 試しの本体。アプリの部品（src/app.mjs）を受け取り、動かし手（jev、random、detour）で目的に向かわせる。
// 画面の読み上げの木から作った要素の表・画面の文・通知を Jev に渡し、2 段の問い（操作、対象）で選ばせる（src/screen.mjs、
// src/decide.mjs）。寄り道つき（detour）は、寄り道を混ぜて壊れないかも確かめる（src/detour.mjs、src/invariants.mjs）。
// コマンドは scenario（jev と random。既定は両方）と chaos（detour.mjs、src/cli.mjs。README.ja.md の「動かし方」）。
//   --drivers は、流す動かし手（jev、random、chaos）。ここでの既定は random（コマンドの既定は src/cli.mjs）
//   chaos は、寄り道つきの Jev（--detour-rate の割合、既定 0.3 で寄り道し、壊れないかを確かめる）。2026-12-15 までの記録では detour
//   どの動かし手でも、例外・コンソールのエラー・5xx は毎手拾う
//   --baseline-runs は、でたらめ（比べる相手）の回数（既定は --runs）。でたらめは Jev を呼ばないので、回数を多くして届く割合を見る
//   --fault は、不具合を仕込む差分を当てたときに、起こす不具合（README.ja.md の「寄り道を混ぜる」）
//   --latency は、アプリを開いたあとの通信の遅れ（ミリ秒。既定 0）。記録に残し、再生でも同じ遅れで流す
//   （src/browser.mjs の slowNetwork）。裏の読み込みが入れた値を書き換える形（src/act.mjs の入れた値の確かめ）は、
//   次の手が読み込みの返る前に行われたときだけ起きる。手のあとに画面が落ち着くのを待つので、Jev の流れで起こすには、
//   遅れを数秒にする必要がある（2026-12-13、Grocy の Consume で、1 秒の遅れでは起きなかった）
//   --jobs は、同時に流す回の数（既定 1。src/pool.mjs）。結果を変えないので、記録の options には残さない
//   jev か detour を流すときだけ、環境変数 TYPESAFE_API_KEY が要る
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { perform } from "./act.mjs";
import { randomOf } from "./random.mjs";
import { appInfo, capabilityNote, goalIdsOf, hasUndo, lookAroundOf, openFor, snapshotOf, versionChangedNote, versionWatch } from "./app.mjs";
import { launchFor, slowNetwork } from "./browser.mjs";
import { actionText, actionSpace, changeNote, chooseWithJev, flatActions } from "./decide.mjs";
import { pickDetour, runDetour, undoRedo } from "./detour.mjs";
import { newMemo } from "./explore.mjs";
import { breakReport, breakTally, diffSnapshots } from "./invariants.mjs";
import { JevError, jevClient } from "./jev.mjs";
import { jobsOf, runPool } from "./pool.mjs";
import { actOf, masked, shapeHash } from "./replay.mjs";
import { planOf, runKey } from "./resume.mjs";
import { closeCalls, compareTable, failedReport, milestoneTable, summaryLine, tally } from "./report.mjs";
import { milestoneTracker } from "./milestones.mjs";
import { lookAround, placeMemory } from "./places.mjs";
import { trackRequests } from "./requests.mjs";
import { screenAfter, settle } from "./screen.mjs";
import { t } from "./i18n.mjs";

const STUCK = 5;

// 試しを流す。args は src/args.mjs の parseArgs の形。out は記録とスクリーンショットを置くフォルダー。返すのは回ごとの結果。
// kept は、止まった試しの続き（--resume。src/resume.mjs）で記録から残す回。それらの回は流さず、新しい記録の頭に入れる
export async function runTrial(app, args, { out, kept = [] }) {
  const DRIVERS = (args.drivers ?? "random").split(",");
  for (const driver of DRIVERS) {
    if (driver !== "jev" && driver !== "random" && driver !== "chaos") {
      throw new Error(t("trial.unknownDriver", { driver }));
    }
  }
  const LIMIT = Number(args.steps ?? 15);
  const RUNS = Number(args.runs ?? 1);
  const RANDOM_RUNS = Number(args["baseline-runs"] ?? RUNS);
  const SEED = Number(args.seed ?? 1);
  const FAULT = args.fault; // 仕込む不具合の名前（アプリの faults。fresh に渡す）。寄り道つき Jev が不具合に行き当たるかを見る
  const DETOUR = Number(args["detour-rate"] ?? 0.3); // detour の、寄り道の割合（field_plan の *-goal と同じ 3 割）
  // 始める前に見回す（src/places.mjs の lookAround）。データを戻せるアプリ（resets）では既定で見回し、--no-look-around で
  // 見回さない（初めて画面を見る利用者として、場所の見つけにくさを測る）。src/app.mjs の lookAroundOf
  // でたらめの動かし手は覚え書きを使わないので、でたらめだけを流すときは見回さない
  const LOOK = lookAroundOf(app, args) && DRIVERS.some((driver) => driver !== "random");
  // 見回しの結果は、目的の始めの場所（start）ごとに 1 度だけ作る（同じ始めの画面の目的で使い回す）
  const looked = new Map();

  const goalIds = goalIdsOf(app, args.goals);
  // 流したときの引数。回ごとの記録に残し、止まった試しの続き（src/resume.mjs）で同じ並びを作り直す
  const options = { drivers: DRIVERS, goals: goalIds, steps: LIMIT, runs: RUNS, baselineRuns: RANDOM_RUNS, seed: SEED, detourRate: DETOUR, fault: FAULT ?? null, latency: Number(args.latency ?? 0) };
  const done = new Set(kept.map(runKey));
  const todo = planOf(options).filter((r) => !done.has(runKey(r)));
  // 目的ごとの乱数の種。目的の番号が g1 のような形なら、その数（2026-12-12 までの記録と同じ並び）。ほかは並びの順
  const goalSeed = (goalId) => Number(goalId.match(/(\d+)$/)?.[1] ?? goalIds.indexOf(goalId) + 1);

  async function solve(browser, goalId, run, driver, jev) {
    const goal = app.goals[goalId];
    const { context, page, watcher } = await openFor(app, browser, goal, { fault: FAULT });
    const latency = Number(args.latency ?? 0);
    await slowNetwork(page, latency);
    trackRequests(page);
    const random = randomOf(SEED * 1000 + run * 100 + goalSeed(goalId));
    const steps = [];
    const history = [];
    const visits = new Map();
    const findings = [];
    const checking = driver === "chaos";
    let same = 0;
    let screen = await settle(page);
    const start = screen.hash; // lostness の、最初に訪れた画面（src/report.mjs）
    const startShape = shapeHash(screen.path, screen.tree); // 記録の再生で、始めの画面が同じかを見る（src/replay.mjs）
    // 再生で始めの画面が違ったときに、どの行が違うかを出すため（数字と ID を伏せた木。2026-12-13、ときどき違ったが、
    // 30 回開いても起こせず、違う行が分からなかった）
    const startTree = masked(screen.tree);
    let data = checking ? await snapshotOf(app, page) : null;
    // 見回しで見つけた場所（src/places.mjs）。その回で通った場所は足さない（直前の操作と重なる。足した版でも、10 手より前の
    // 場所へ戻ろうとした回はなく、何も変わらなかった。2026-12-16 の field_plan）
    const memory = placeMemory(screen);
    if (LOOK) {
      for (const place of looked.get(goal.start ?? null)?.found ?? []) memory.add(place.screen, place.reachedBy);
    }
    // 途中の目印（src/milestones.mjs）。始めの画面と、手のあとの画面ごとに調べる
    const marks = milestoneTracker(goal);
    // 寄り道のでたらめの手の覚え（src/explore.mjs の newMemo。部品を選んだ回数と、前に打った欄）。回ごとに持つ
    const detourMemo = newMemo();
    await marks.update(0, page);
    let lastChange = null; // 直前のデータの変更（元に戻すの確かめに使う）
    let result = "limit";
    const collect = (step, found) => findings.push(...found.map((f) => ({ step, ...f })));
    // 道具の誤り（待ち切れ、読み取りの失敗）は、その回を tool-error にして、そこまでの手の記録と、止まった所を残す
    let toolError;
    let endCheck;
    try {
      for (let step = 1; step <= LIMIT; step += 1) {
        collect(step - 1, watcher.drain());
        if (step > 1) {
          await marks.update(step - 1, page);
        }
        if (await goal.reached(page)) {
          result = "reached";
          break;
        }
        // 吹き出しや覆いの後ろの部品と、見えない部品を、候補から外す（src/screen.mjs の screenAfter）
        screen = await screenAfter(page, screen);
        const space = actionSpace(screen, goal.values);
        const flat = flatActions(space);
        const blocked = screen.elements.filter((element) => element.covered || element.invisible).length;
        if (checking && random() < DETOUR) {
          // 寄り道は、行き詰まりの数には入れない。Jev には、直前の操作として見せる（画面が変わったわけが分かるように）
          const shown = screen;
          const before = screen.hash;
          const pick = await pickDetour(app, page, screen, space, lastChange, random, { memo: detourMemo });
          // 再生できる形（src/replay.mjs）。対象の順番は、選んだ画面の要素の表で数える
          const act = pick.choice ? actOf(pick.choice, screen.elements) : undefined;
          const d = await runDetour(page, app, screen, pick, data, lastChange);
          screen = await settle(page);
          data = d.data;
          lastChange = d.lastChange;
          collect(step, d.findings);
          history.push({ action: `(interruption, not chosen by you) ${d.label}`, result: changeNote(shown, screen) });
          steps.push({ step, elements: screen.elements.length, actions: flat.length, ...(blocked ? { blocked } : {}), modal: screen.modal, chosen: d.label, ...(act ? { act } : {}), asked: [], detour: pick.kind, outcome: d.outcome, changed: screen.hash !== before, screen: screen.hash, shape: shapeHash(screen.path, screen.tree), statuses: screen.statuses, ...(d.findings.length ? { findings: d.findings.map((f) => f.kind) } : {}) });
          continue;
        }
        let choice;
        if (driver !== "random") {
          try {
            choice = await chooseWithJev(jev, app.description, goal, screen, space, history, memory.lines());
          } catch (error) {
            // Jev の都合で止まった回は、UI の迷いとは分けて数える（結果を jev:種類 にする）
            if (!(error instanceof JevError)) {
              throw error;
            }
            steps.push({ step, elements: screen.elements.length, actions: flat.length, ...(blocked ? { blocked } : {}), modal: screen.modal, chosen: null, asked: [], outcome: `jev:${error.kind}`, error: error.message, ...(error.status ? { status: error.status } : {}) });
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
        const shown = screen;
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
        // 何が変わったか（出た知らせ、開いた窓、新しい部品）を書く（src/decide.mjs の changeNote）
        const note = outcome !== "ok" ? `could not do it (${outcome})` : changeNote(shown, screen);
        history.push({ action: actionText(choice), result: note });
        steps.push({ ...record, outcome, changed: screen.hash !== before, screen: screen.hash, shape: shapeHash(screen.path, screen.tree), statuses: screen.statuses, ...(screen.settled ? {} : { unsettled: true }), ...(screen.pending ? { pending: true } : {}) });
        if (same >= STUCK || Math.max(...visits.values()) >= STUCK) {
          result = "stuck";
          break;
        }
      }
      if (steps.length > 0) {
        await marks.update(steps.length, page);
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
    const milestones = marks.result();
    const places = memory.lines();
    return { app: info, driver, goal: goalId, run, result, ...(latency ? { latency } : {}), start, startShape, startTree, steps, findings, ...(milestones ? { milestones } : {}), lookAround: LOOK, options, ...(places ? { places } : {}), ...(endCheck ? { endCheck } : {}), ...(toolError ? { error: toolError } : {}) };
  }

  mkdirSync(out, { recursive: true });
  // 記録は、回が終わるたびに書き直す（途中で止まっても、終わった回が残る。広く探す src/run-explore.mjs と同じ）
  const file = join(out, `${DRIVERS.join("+")}-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  const save = (list) => writeFileSync(file, JSON.stringify(list, null, 1));
  const jev = DRIVERS.some((driver) => driver !== "random") ? jevClient() : null;
  const browser = await launchFor(app);
  if (kept.length) {
    console.log(t("trial.resuming", { kept: kept.length, todo: todo.length }));
  }
  if (LOOK) {
    // 見回しは、流す回のある目的だけ
    for (const goalId of goalIds.filter((id) => todo.some((r) => r.goal === id))) {
      const key = app.goals[goalId].start ?? null;
      if (!looked.has(key)) {
        looked.set(key, await lookAround(app, browser, app.goals[goalId], { log: (line) => console.log(`${goalId}: ${line}`), jobs: jobsOf(args) }));
      }
    }
  }
  const info = await appInfo(app);
  // 回ごとに版を読み直す（src/app.mjs の versionWatch）
  const versionChanged = versionWatch(app, info.version);
  // 版の変わり目。同時に流しているときは、変わったときに流れていた回のどれにも印を付ける
  const changes = [];
  let results = [...kept];
  const finished = new Array(todo.length);
  // Jev に断られて止めたときの文。記録を書いたあとに出す（道具の誤りではないので、スタックは出さない）
  let stopped = null;
  // 断られたら新しい回は始めず、流れている回は終わりまで流す
  let rejected = null;
  try {
    await runPool(todo, jobsOf(args), async ({ driver, goal: goalId, run }, index) => {
      const seen = changes.length;
      let r;
      try {
        r = await solve(browser, goalId, run, driver, jev);
      } catch (error) {
        // 道具の誤り（待ち切れ、読み取りの失敗）。その回だけ記録して、残りは流す。届いた割合には数えない
        r = { app: info, driver, goal: goalId, run, result: "tool-error", error: error.message.split("\n")[0], steps: [], findings: [], lookAround: LOOK, options };
      }
      const change = await versionChanged();
      if (change) {
        changes.push(change);
      }
      if (changes.length > seen) {
        r.versionChanged = { before: changes[seen].before, after: changes.at(-1).after };
      }
      // 記録は、終わった順ではなく、流す並びの順に置く
      finished[index] = r;
      results = [...kept, ...finished.filter(Boolean)];
      save(results);
      console.log(summaryLine(r));
      if (change) {
        console.log(t("app.versionChanged", change));
      }
      if (r.result === "jev:rejected") {
        rejected ??= r;
      }
    }, { stop: () => rejected !== null });
    if (rejected) {
      // 402 はクレジット切れ。キーや頼みの形の誤りとは、直し方が違う
      const done = results.filter((r) => r.result !== "jev:rejected").length;
      stopped = rejected.steps.at(-1)?.status === 402 ? t("trial.creditsStop", { done, command: DRIVERS.includes("chaos") ? "chaos" : "scenario", file }) : t("trial.rejectedStop");
    }
  } finally {
    console.log(tally(results));
    console.log(`\n${compareTable(results)}`);
    if (DRIVERS.some((driver) => driver !== "random")) {
      console.log(`\n${closeCalls(results)}`);
    }
    const failedRuns = failedReport(results);
    if (failedRuns) {
      console.log(`\n${failedRuns}`);
    }
    const marked = milestoneTable(results);
    if (marked) {
      console.log(`\n${marked}`);
    }
    console.log(`\n${breakTally(results)}\n${breakReport(results)}`);
    const changedNote = versionChangedNote(results, (r) => `${r.driver}:${r.goal}#${r.run}`);
    if (changedNote) {
      console.log(changedNote);
    }
    const note = DRIVERS.includes("chaos") ? capabilityNote(app) : null;
    if (note) {
      console.log(note);
    }
    await browser.close();
    save(results);
    console.log(t("common.record", { file }));
    if (jev) {
      const spent = jev.spent();
      console.log(t("trial.spent", { calls: spent.calls, tokens: spent.inputTokens, usd: spent.usd.toFixed(4) }));
    }
  }
  if (stopped) {
    console.error(stopped);
    process.exitCode = 1;
  }
  return results;
}
