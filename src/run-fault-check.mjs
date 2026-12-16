// 異常の確かめの感度を見る本体。不具合を仕込む差分を当てたアプリで、不具合ごとに決まった手順（アプリの faults）を流し、
//   仕込んだとき（fault を渡して開く）: その不具合の種類を指摘する
//   仕込まないとき（対照）: 異常の種類を指摘しない
// かを見る（README.ja.md の「寄り道を混ぜる」）。Jev は呼ばない（キーは要らない）。確かめの部品を変えたときに流す。
// コマンドは verify faults（detour.mjs。前の check-faults）。指摘があれば、コマンドの終了コードを 1 にする。
import { openFor } from "./app.mjs";
import { launchFor } from "./browser.mjs";
import { faultFindings, faultReport } from "./fault-check.mjs";
import { t } from "./i18n.mjs";

// 差分が当たっていない（全部の異常で同じなので、1 つ目で止める）
class NotReady extends Error {}

const firstLine = (error) => error.message.replace(/\x1b\[[0-9;]*m/g, "").split("\n")[0];

// 新しい文脈で手順を流し、出た指摘の種類の並びを返す（流し始めまでに出たコンソールのエラーなども入れる）
async function observe(app, browser, name, fault) {
  const { context, page, watcher } = await openFor(app, browser, null, { fault });
  page.setDefaultTimeout(10000);
  try {
    if (app.faultsReady && !(await app.faultsReady(page))) {
      throw new NotReady(t("faults.notReady", { name: app.name }));
    }
    const found = await app.faults[name].run(page, watcher, app);
    return [...new Set([...found, ...watcher.drain()].map((f) => f.kind))];
  } catch (error) {
    if (error instanceof NotReady) {
      throw error;
    }
    return { error: firstLine(error) };
  } finally {
    await context.close();
  }
}

// 感度を見る。args は src/args.mjs の parseArgs の形（--faults）。返すのは仕込む不具合ごとの結果（src/fault-check.mjs の形）
export async function runFaultCheck(app, args) {
  if (!app.faults) {
    throw new Error(t("faults.none", { name: app.name }));
  }
  const names = (args.faults ?? Object.keys(app.faults).join(",")).split(",");
  const browser = await launchFor(app);
  const results = [];
  try {
    for (const name of names) {
      if (!app.faults[name]) {
        throw new Error(t("faults.unknown", { name, known: Object.keys(app.faults) }));
      }
      const withFault = await observe(app, browser, name, name);
      const without = await observe(app, browser, name, null);
      const result = { fault: name, expect: app.faults[name].expect, withFault, without };
      results.push(result);
      const n = faultFindings([result]).length;
      console.log(`${name}: ${n === 0 ? "ok" : t("common.findings", { n })}`);
    }
  } finally {
    await browser.close();
  }
  console.log(`\n${faultReport(results)}`);
  return results;
}

export { faultFindings };
