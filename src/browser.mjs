// ブラウザーの起動。Playwright は、このマシンのグローバルの playwright-core（1.65.0）を使い、ブラウザーはシステムの Chrome。
// playwright install は流さない（別の Playwright の install が、ほかのリポジトリのブラウザーを壊したことがある）。
// 別のマシンでは、環境変数 DETOUR_PLAYWRIGHT（playwright-core のフォルダー）と DETOUR_CHROME（Chrome の実行ファイル）で変える。
// アプリの部品（src/app.mjs）が launch を持てば、そちらを使う。
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const PLAYWRIGHT = process.env.DETOUR_PLAYWRIGHT ?? "C:/Users/kyonh/AppData/Roaming/fnm/node-versions/v24.16.0/installation/node_modules/playwright-core";
const CHROME = process.env.DETOUR_CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";

export const { chromium } = require(PLAYWRIGHT);

export const launch = () => chromium.launch({ executablePath: CHROME, headless: true });

// アプリの部品の launch か、既定の launch
export const launchFor = (app) => (app.launch ? app.launch() : launch());
