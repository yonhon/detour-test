// 壊れの確かめの感度を見る。壊れを仕込む差分（patches/faults.patch）を当てた Actual で、壊れごとに決まった手順を流し、
//   仕込んだとき（localStorage の detour-fault）: その壊れの種類を指摘する
//   仕込まないとき（対照）: 壊れの種類を指摘しない
// かを見る（README.md の「壊れないかを見る」）。Jev は呼ばない（キーは要らない）。手順は、寄り道つき Jev と同じ部品
// （src/detour.mjs）で確かめる。確かめの部品を変えたときに流す。
// 前もって差分を当て（git apply）、Actual を http://localhost:3001 で立ち上げておく。終わったら差分を外す（git apply -R）。
// 実行: node trials/actual/check-faults.mjs [--faults reload-data,undo-wrong]
// 指摘があれば、終了コードを 1 にする。
import { parseArgs } from "../../src/args.mjs";
import { cancelCheck, reloadCheck, stateOf, undoRedo } from "../../src/detour.mjs";
import { faultFindings, faultReport } from "../../src/fault-check.mjs";
import { settle } from "../../src/screen.mjs";
import { ACTUAL, fresh, launch } from "./app.mjs";

// 壊れごとの手順。page を受け取り、確かめの指摘（{ kind, detail } の並び）を返す
const FAULTS = {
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
    run: async (page) => {
      const screen = await settle(page);
      return (await reloadCheck(page, ACTUAL, await stateOf(page, ACTUAL, screen))).findings;
    },
  },
  // 元に戻すたびに、支払先を 1 つ足す。グループを足してから、元に戻してやり直す
  "undo-wrong": {
    expect: "undo-wrong",
    run: async (page) => {
      await settle(page);
      const before = await ACTUAL.snapshot(page);
      await page.getByRole("button", { name: "Add group" }).click();
      await page.getByRole("textbox", { name: "New group name" }).fill("Farm");
      await page.getByRole("button", { name: "Add group" }).click();
      await settle(page);
      const after = await ACTUAL.snapshot(page);
      // 入力欄にいると元に戻すが効かないので、寄り道つき Jev の回の終わりと同じく Escape で抜ける
      await page.keyboard.press("Escape");
      await settle(page);
      return (await undoRedo(page, ACTUAL, { label: "add group Farm", before, after })).findings;
    },
  },
  // 窓で Escape を押すと、支払先を 1 つ足す。口座を足す窓を開いて Escape
  "cancel-data": {
    expect: "cancel-data",
    run: async (page) => {
      const screen = await settle(page);
      const before = await stateOf(page, ACTUAL, screen);
      const r = await cancelCheck(page, ACTUAL, before, screen, () => page.getByRole("button", { name: "Add account" }).click(), 'tap button "Add account"');
      if (!r.cancelled) {
        throw new Error("口座を足す窓が開かなかった");
      }
      return r.findings;
    },
  },
};

const args = parseArgs(process.argv.slice(2));
const names = (args.faults ?? Object.keys(FAULTS).join(",")).split(",");

const firstLine = (error) => error.message.replace(/\x1b\[[0-9;]*m/g, "").split("\n")[0];

// 新しい文脈で手順を流し、出た指摘の種類の並びを返す（流し始めまでに出たコンソールのエラーなども入れる）
async function observe(browser, name, fault) {
  const { context, page, watcher } = await fresh(browser, { fault });
  page.setDefaultTimeout(10000);
  try {
    if (!(await page.evaluate(() => Array.isArray(window.__detourFaults)))) {
      throw new Error("壊れを仕込む差分が当たっていません（trials/actual/patches/faults.patch を git apply してから立ち上げる）");
    }
    const found = await FAULTS[name].run(page, watcher);
    return [...new Set([...found, ...watcher.drain()].map((f) => f.kind))];
  } catch (error) {
    if (/差分が当たっていません/.test(error.message)) {
      throw error;
    }
    return { error: firstLine(error) };
  } finally {
    await context.close();
  }
}

const browser = await launch();
const results = [];
try {
  for (const name of names) {
    if (!FAULTS[name]) {
      throw new Error(`知らない壊れです: ${name}（${Object.keys(FAULTS).join("、")}）`);
    }
    const withFault = await observe(browser, name, name);
    const without = await observe(browser, name, null);
    const result = { fault: name, expect: FAULTS[name].expect, withFault, without };
    results.push(result);
    const n = faultFindings([result]).length;
    console.log(`${name}: ${n === 0 ? "ok" : `指摘 ${n} 件`}`);
  }
} finally {
  await browser.close();
}
console.log(`\n${faultReport(results)}`);
process.exitCode = faultFindings(results).length > 0 ? 1 : 0;
