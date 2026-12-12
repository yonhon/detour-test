// Actual（手元のクローン、http://localhost:3001）を、ブラウザーで「Try the demo」の作り物の家計簿として開く。
// trial.mjs（Jev・でたらめの試し）と check-goals.mjs（目的の判定の確かめ）で使う。
import { createRequire } from "node:module";
import { watchPage } from "../../src/invariants.mjs";

const require = createRequire(import.meta.url);
export const { chromium } = require("C:/Users/kyonh/AppData/Roaming/fnm/node-versions/v24.16.0/installation/node_modules/playwright-core");

export const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
export const APP_URL = "http://localhost:3001";

export const launch = () => chromium.launch({ executablePath: CHROME, headless: true });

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

// src/detour.mjs に渡す、Actual の部品
export const ACTUAL = { snapshot, ready, undo: UNDO };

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
