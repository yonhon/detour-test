// Actual（手元のクローン、http://localhost:3001）を、ブラウザーで「Try the demo」の作り物の家計簿として開く。
// trial.mjs（Jev・でたらめの試し）と check-goals.mjs（目的の判定の確かめ）で使う。
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
export const { chromium } = require("C:/Users/kyonh/AppData/Roaming/fnm/node-versions/v24.16.0/installation/node_modules/playwright-core");

export const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
export const APP_URL = "http://localhost:3001";

export const launch = () => chromium.launch({ executablePath: CHROME, headless: true });

// 新しい文脈で、デモの家計簿を開いた最初の画面にする。回ごとに作り直すので、前の回の変更は残らない
export async function fresh(browser) {
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: "en-US", timezoneId: "Asia/Tokyo" });
  const page = await context.newPage();
  await page.goto(APP_URL, { waitUntil: "load", timeout: 120000 });
  await page.getByRole("button", { name: "Try the demo" }).click({ timeout: 60000 });
  // 予算の表が出そろうまで待つ。サイドバーだけの画面（要素 25 個）が 2 秒近く続くことがあり、決まった秒数の待ちでは
  // 表の出る前の画面を読む回があった（2026-12-12 の g1 で 25 個）
  await page.getByRole("button", { name: /^Open budget menu for .+ group$/ }).first().waitFor({ timeout: 60000 });
  return { context, page };
}
