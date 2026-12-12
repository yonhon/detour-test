// ブラウザーの起動。Playwright は playwright-core（ブラウザーを落とさない版）を使い、ブラウザーはインストール済みの Google Chrome。
// どちらも、このリポジトリーや試すアプリのリポジトリーに入れる必要はなく、マシンに入っていればよい（docs/getting-started.md）。
//   playwright-core: 環境変数 DETOUR_PLAYWRIGHT（フォルダー）があればそれ。なければ、このリポジトリーから import できるもの
//                    （npm install playwright-core をした場合）、それもなければ、いま動いている Node のグローバルのフォルダー
//                    （npm install -g playwright-core で入る所）
//   Chrome:          環境変数 DETOUR_CHROME（実行ファイル）があればそれ。なければ Playwright の channel "chrome"
//                    （OS の決まった場所にあるインストール済みの Chrome）
// playwright install（ブラウザーのダウンロード）は使わない。
// アプリの部品（src/app.mjs）が launch を持てば、そちらを使う。
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);

// Node のグローバルのフォルダー。Windows は node.exe の隣の node_modules、ほかは <prefix>/lib/node_modules
export const globalModules = (execPath = process.execPath, platform = process.platform) =>
  platform === "win32" ? join(dirname(execPath), "node_modules") : join(dirname(execPath), "..", "lib", "node_modules");

// playwright-core を探す。返すのは { chromium, from }（from は見つけた所。知らせに使う）
export function findPlaywright(env = process.env) {
  const tried = [];
  const candidates = [
    env.DETOUR_PLAYWRIGHT ? { path: env.DETOUR_PLAYWRIGHT, from: "環境変数 DETOUR_PLAYWRIGHT" } : null,
    { path: "playwright-core", from: "このリポジトリーの node_modules" },
    { path: join(globalModules(), "playwright-core"), from: "Node のグローバルのフォルダー" },
  ].filter(Boolean);
  for (const c of candidates) {
    if (c.path !== "playwright-core" && !existsSync(c.path)) {
      tried.push(c.path);
      continue;
    }
    try {
      return { chromium: require(c.path).chromium, from: c.from };
    } catch {
      tried.push(c.path);
    }
  }
  throw new Error(
    `playwright-core が見つかりません（探した所: ${tried.join("、")}）。npm install -g playwright-core で入れるか、環境変数 DETOUR_PLAYWRIGHT でフォルダーを指す（docs/getting-started.md）`,
  );
}

// 起動のしかた（Chrome の実行ファイルか、channel）
export const chromeOptions = (env = process.env) => (env.DETOUR_CHROME ? { executablePath: env.DETOUR_CHROME } : { channel: "chrome" });

export async function launch() {
  const { chromium } = findPlaywright();
  try {
    return await chromium.launch({ ...chromeOptions(), headless: true });
  } catch (error) {
    throw new Error(
      `Chrome を起動できません（${error.message.split("\n")[0]}）。Google Chrome を入れるか、環境変数 DETOUR_CHROME で実行ファイルを指す（docs/getting-started.md）`,
    );
  }
}

// アプリの部品の launch か、既定の launch
export const launchFor = (app) => (app.launch ? app.launch() : launch());

// 通信に遅れを入れる（Chrome の DevTools の通信の真似）。裏の読み込みが返る前に次の手が行われる形（入れた値が、あとで
// 返ってきた読み込みに書き換えられる。2026-12-13 の Grocy）を起こしやすくする。0 なら何もしない
export async function slowNetwork(page, latency) {
  if (!latency) {
    return;
  }
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency, downloadThroughput: -1, uploadThroughput: -1 });
}
