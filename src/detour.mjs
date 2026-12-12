// 寄り道の確かめを、ブラウザーで行う部品（README.md の「壊れないかを見る」）。指摘の作り方は src/invariants.mjs。
// app はアプリごとの部品: { snapshot(page) データの写し、ready(page, opts) 読み直したあとの待ち、undo: { undo, redo } キー }。
// trials/actual/trial.mjs（寄り道つき Jev）と trials/actual/check-faults.mjs（壊れを仕込んだアプリでの確かめ）で使う。
import { cancelFindings, reloadFindings, undoFindings } from "./invariants.mjs";
import { settle } from "./screen.mjs";

// before と after の形: { data, hash, path, tree }（データの写しと、画面のハッシュ・パス・木）
export const stateOf = async (page, app, screen) => ({ data: await app.snapshot(page), hash: screen.hash, path: screen.path, tree: screen.tree });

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
  const undone = await app.snapshot(page);
  await page.keyboard.press(app.undo.redo);
  const screen = await settle(page);
  const data = await app.snapshot(page);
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
  const data = await app.snapshot(page);
  const findings = cancelled ? cancelFindings(before, { data, hash: screen.hash, tree: screen.tree }, label) : [];
  return { findings, cancelled, screen, data };
}
