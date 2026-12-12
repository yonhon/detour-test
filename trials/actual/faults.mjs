// Actual に仕込む壊れ（patches/faults.patch。localStorage の detour-fault で切り替える）と、壊れごとの決まった手順。
// src/run-fault-check.mjs が、仕込んだときと仕込まないときで流す（README.md の「確かめの感度」）。
import { cancelCheck, reloadCheck, stateOf, undoRedo } from "../../src/detour.mjs";
import { settle } from "../../src/screen.mjs";

// 壊れごとの手順。page、watcher（src/invariants.mjs の watchPage）、app（アプリの部品）を受け取り、
// 確かめの指摘（{ kind, detail } の並び）を返す
export const FAULTS = {
  // 「Enable privacy mode」を押すと、拾われない例外
  exception: {
    expect: "exception",
    run: async (page, watcher) => {
      watcher.drain();
      await page.getByRole("button", { name: "Enable privacy mode" }).click();
      await settle(page);
      await page.waitForTimeout(500);
      return watcher.drain();
    },
  },
  // 家計簿を開くたびに、支払先を 1 つ足す
  "reload-data": {
    expect: "reload-data",
    run: async (page, watcher, app) => {
      const screen = await settle(page);
      return (await reloadCheck(page, app, await stateOf(page, app, screen))).findings;
    },
  },
  // 元に戻すたびに、支払先を 1 つ足す。グループを足してから、元に戻してやり直す
  "undo-wrong": {
    expect: "undo-wrong",
    run: async (page, watcher, app) => {
      await settle(page);
      const before = await app.snapshot(page);
      await page.getByRole("button", { name: "Add group" }).click();
      await page.getByRole("textbox", { name: "New group name" }).fill("Farm");
      await page.getByRole("button", { name: "Add group" }).click();
      await settle(page);
      const after = await app.snapshot(page);
      // 入力欄にいると元に戻すが効かないので、寄り道つき Jev の回の終わりと同じく Escape で抜ける
      await page.keyboard.press("Escape");
      await settle(page);
      return (await undoRedo(page, app, { label: "add group Farm", before, after })).findings;
    },
  },
  // 窓で Escape を押すと、支払先を 1 つ足す。口座を足す窓を開いて Escape
  "cancel-data": {
    expect: "cancel-data",
    run: async (page, watcher, app) => {
      const screen = await settle(page);
      const before = await stateOf(page, app, screen);
      const r = await cancelCheck(page, app, before, screen, () => page.getByRole("button", { name: "Add account" }).click(), 'tap button "Add account"');
      if (!r.cancelled) {
        throw new Error("口座を足す窓が開かなかった");
      }
      return r.findings;
    },
  },
};
