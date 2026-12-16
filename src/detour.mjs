// 寄り道の確かめを、ブラウザーで行う部品（README.ja.md の「寄り道を混ぜる」）。指摘の作り方は src/invariants.mjs。
// app はアプリの部品（src/app.mjs）。使うのは ready と、あれば snapshot（データの写し）と undo（元に戻すキー）。
// snapshot がなければデータは比べず、画面だけを比べる。src/run-trial.mjs（寄り道つき Jev）、src/run-replay.mjs（記録の再生）、
// src/run-fault-check.mjs（不具合を仕込んだアプリでの確かめ）で使う。
import { perform } from "./act.mjs";
import { hasUndo, snapshotOf } from "./app.mjs";
import { actionText, flatActions } from "./decide.mjs";
import { newMemo, pickAction, valuePool } from "./explore.mjs";
import { cancelFindings, diffSnapshots, reloadFindings, undoFindings } from "./invariants.mjs";
import { settle } from "./screen.mjs";

// before と after の形: { data, hash, path, tree }（データの写しと、画面のハッシュ・パス・木）
export const stateOf = async (page, app, screen) => ({ data: await snapshotOf(app, page), hash: screen.hash, path: screen.path, tree: screen.tree });

// 読み直す。データも画面も変わらないか。返すのは { findings, screen, data }
export async function reloadCheck(page, app, before) {
  await page.reload({ waitUntil: "load", timeout: 120000 });
  await app.ready(page, { timeout: 15000, soft: true });
  const screen = await settle(page);
  const after = await stateOf(page, app, screen);
  return { findings: reloadFindings(before, after), screen, data: after.data };
}

// 元に戻してやり直す。戻すと直前の変更（lastChange: { label, before, after }）の前、やり直すと後のデータか。
// 返すのは { findings, screen, data }
export async function undoRedo(page, app, lastChange) {
  await page.keyboard.press(app.undo.undo);
  await settle(page);
  const undone = await snapshotOf(app, page);
  await page.keyboard.press(app.undo.redo);
  const screen = await settle(page);
  const data = await snapshotOf(app, page);
  return { findings: undoFindings(lastChange, undone, data), screen, data };
}

// open（押すなどの手）を行い、窓が開いたら Escape で閉じる。データは変わらず、画面は押す前に戻るか。
// 窓が開かなければ、確かめはしない（cancelled: false）。返すのは { findings, cancelled, screen, data }
export async function cancelCheck(page, app, before, beforeScreen, open, label) {
  await open();
  let screen = await settle(page);
  let cancelled = false;
  if (screen.modal && !beforeScreen.modal) {
    await page.keyboard.press("Escape");
    screen = await settle(page);
    cancelled = true;
  }
  const data = await snapshotOf(app, page);
  const findings = cancelled ? cancelFindings(before, { data, hash: screen.hash, tree: screen.tree }, label) : [];
  return { findings, cancelled, screen, data };
}

// 戻る・進むの行き先があるか（Chrome の Navigation API。同じ出どころの行き先だけを数える）
export const navOf = (page) =>
  page.evaluate(() => (window.navigation ? { back: navigation.canGoBack, forward: navigation.canGoForward } : { back: history.length > 1, forward: false })).catch(() => ({ back: false, forward: false }));

// 寄り道を選ぶ（src/run-trial.mjs の detour の動かし手と、src/run-explore.mjs の確かめる区切り）。行うのは src/detour.mjs の runDetour。
//   random: でたらめの手を 1 つ。fuzz と同じ選び方（src/explore.mjs の pickAction。境目の値、欄の種類に合う値、同じ欄への
//           打ち足し、あまり押していない部品の重み、戻る・進む）。目的の値だけを打っていた版では、field_plan の chaos の寄り道
//           38 手で異常は 0、fuzz で見つかった例外（数の欄の大きな数、戻る、日付の片方だけ）は、どれも起こせなかった（2026-12-16）
//   reload: 読み直す（窓が開いていないときだけ）
//   undo:   元に戻してやり直す（アプリに元に戻すキーとデータの写しがあり、直前の変更があり、入力欄にいないときだけ）
//   cancel: でたらめに押して、窓が開いたら Escape で閉じる
// 返すのは { kind, choice }（choice は random と cancel のときだけ）。options の memo は回のあいだ持つ fuzz の覚え（newMemo。
// 部品を選んだ回数と、前に打った欄）、pool は打つ値の候補（既定は全部の目的の values）
export async function pickDetour(app, page, screen, space, lastChange, random, { memo = newMemo(), pool = valuePool(app) } = {}) {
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
  if (kind === "random") {
    const choice = pickAction(random, screen, await navOf(page), pool, memo);
    if (choice) {
      return { kind, choice };
    }
  }
  const targets = kind === "cancel" ? space.targets.tap.map((target) => ({ op: "tap", target })) : flatActions(space);
  return { kind, choice: targets[Math.floor(random() * targets.length)] };
}

// 寄り道を行う。pick は { kind, choice }（kind が random と cancel のときだけ choice。src/act.mjs の perform に渡す形）。
// 選ぶのは動かし手（src/run-trial.mjs）で、記録の再生（src/run-replay.mjs）は記録した寄り道をそのまま渡す。
//   random: 手を 1 つ行う
//   reload: 読み直す。データも画面も変わらないか
//   undo:   元に戻してやり直す。戻すと直前の変更の前、やり直すと後のデータか
//   cancel: 押して、窓が開いたら Escape で閉じる。データは変わらず、画面は押す前に戻るか
// 返すのは { label, outcome, findings, data, lastChange }。data と lastChange は寄り道のあとのもの
export async function runDetour(page, app, screen, pick, data, lastChange) {
  const { kind, choice } = pick;
  const before = { data, hash: screen.hash, path: screen.path, tree: screen.tree };
  if (kind === "reload") {
    const r = await reloadCheck(page, app, before);
    // 元に戻すの履歴は画面の中にだけあるので、読み直すと消える
    return { label: "reload the page", outcome: "ok", findings: r.findings, data: r.data, lastChange: null };
  }
  if (kind === "undo") {
    const r = await undoRedo(page, app, lastChange);
    return { label: "press undo, then redo", outcome: "ok", findings: r.findings, data: r.data, lastChange };
  }
  const label = actionText(choice);
  let outcome;
  const act = async () => {
    outcome = await perform(page, screen, choice);
  };
  let r;
  if (kind === "cancel") {
    r = await cancelCheck(page, app, before, screen, act, label);
  } else {
    await act();
    await settle(page);
    r = { findings: [], cancelled: false, data: await snapshotOf(app, page) };
  }
  const changed = data !== null && r.data !== null && diffSnapshots(data, r.data) !== null;
  return {
    label: r.cancelled ? `${label}, then Escape` : label,
    outcome,
    findings: r.findings,
    data: r.data,
    lastChange: changed ? { label, before: data, after: r.data } : lastChange,
  };
}
