// Actual のアプリの部品（src/app.mjs の決まり）。手元のクローン（http://localhost:3001）を、ブラウザーで「Try the demo」の
// 作り物の家計簿として開く。コマンドは detour.mjs の --app actual（README.md の「動かし方」）。
import { execFileSync } from "node:child_process";
import { watchPage } from "../../src/invariants.mjs";
import { FAULTS } from "./faults.mjs";
import { GOALS } from "./goals.mjs";

export const APP_URL = "http://localhost:3001";
const CLONE = "C:/Users/kyonh/Project/third_party/actual";

// 予算の表が出そろうまで待つ。サイドバーだけの画面（要素 25 個）が 2 秒近く続くことがあり、決まった秒数の待ちでは
// 表の出る前の画面を読む回があった（2026-12-12 の g1 で 25 個）。読み直したあとも、同じ印を待つ（予算の画面のとき）
// 読み直したあとは、印の出ない画面（家計簿を閉じた画面など）もあるので、soft にして timeout で待つのをやめる
export async function ready(page, { timeout = 60000, soft = false } = {}) {
  const mark =
    new URL(page.url()).pathname === "/budget"
      ? page.getByRole("button", { name: /^Open budget menu for .+ group$/ }).first()
      : page.getByRole("link", { name: "Budget", exact: true });
  try {
    await mark.waitFor({ timeout });
  } catch (error) {
    if (!soft) {
      throw error;
    }
  }
}

// データの写し（src/invariants.mjs で比べる）。Actual は window.$query と window.$q を出しているので、それで表を読む。
// 予算額（zero_budgets）、予定（schedules）、ルール（rules）も入れる。取引は分割の子も含める。
// 読めないとき（家計簿を閉じた画面など）は null（データは比べない）
const TABLES = ["accounts", "category_groups", "categories", "payees", "transactions", "zero_budgets", "schedules", "rules"];
export const snapshot = (page) =>
  page.evaluate(async (tables) => {
    try {
      const out = {};
      for (const table of tables) {
        let query = window.$q(table).select("*");
        if (table === "transactions") {
          query = query.options({ splits: "all" });
        }
        out[table] = (await window.$query(query)).data;
      }
      return out;
    } catch {
      return null;
    }
  }, TABLES);

// 元に戻す・やり直すのキー（src/index.tsx。入力欄にいるときは効かない）
export const UNDO = { undo: "Control+z", redo: "Control+Shift+z" };


// 新しい文脈で、デモの家計簿を開いた最初の画面にする。回ごとに作り直すので、前の回の変更は残らない。
// watcher は、開く前から例外・コンソールのエラー・5xx を拾う（src/invariants.mjs の watchPage）。
// fault を渡すと、壊れを仕込む差分（patches/faults.patch）の壊れを起こす（localStorage の detour-fault）
export async function fresh(browser, { fault } = {}) {
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: "en-US", timezoneId: "Asia/Tokyo" });
  if (fault) {
    await context.addInitScript((name) => localStorage.setItem("detour-fault", name), fault);
  }
  const page = await context.newPage();
  const watcher = watchPage(page);
  await page.goto(APP_URL, { waitUntil: "load", timeout: 120000 });
  await page.getByRole("button", { name: "Try the demo" }).click({ timeout: 60000 });
  await ready(page);
  return { context, page, watcher };
}

// クローンのコミット。差分（patches/ の name-controls.patch や faults.patch）を当てていれば「+変更あり」を付ける
function version() {
  const git = (...args) => execFileSync("git", ["-C", CLONE, ...args], { encoding: "utf8" }).trim();
  return `${git("rev-parse", "--short", "HEAD")}${git("status", "--porcelain", "--untracked-files=no") ? "+変更あり" : ""}`;
}

// 壊れを仕込む差分（patches/faults.patch）が当たっているか
const faultsReady = (page) => page.evaluate(() => Array.isArray(window.__detourFaults));

export default {
  name: "actual",
  description: "A personal budgeting app in the browser. You only know what the screen shows.",
  goals: GOALS,
  fresh,
  ready,
  snapshot,
  undo: UNDO,
  version,
  faults: FAULTS,
  faultsReady,
};
