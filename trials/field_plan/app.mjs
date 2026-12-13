// field_plan のアプリの部品（src/app.mjs の決まり）。field_plan のリポジトリの app/ を、ここで小さなサーバーで配り、
// ローカルの保存（?local=1&strict=1。データはブラウザーの localStorage の field_plan_local）で開く。DB にはつながない。
// strict は、保存の遅れと、DB の外部キー（親の行より先に子の行を書けない）をまねる。
// 始めのデータは、field_plan のテストの作り物（tests/random/record-model.mjs の recordSeed。圃場 1、畝 2 本、作付 2、農薬 1 剤）。
// 画面の外への通信は、どれも止める（Supabase、天気、フォントなど。?local=1 は使わないが、念のため）。
// field_plan の置き場所は、環境変数 FIELD_PLAN で変えられる。field_plan のリポジトリは変えない。
// コマンドは detour.mjs の --app trials/field_plan/app.mjs
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { pathToFileURL } from "node:url";
import { watchPage } from "../../src/invariants.mjs";
import { GOALS } from "./goals.mjs";

export const FIELD_PLAN = process.env.FIELD_PLAN ?? "C:/Users/kyonh/Project/field_plan";
const APP = join(FIELD_PLAN, "app");
const LOCAL_KEY = "field_plan_local";
const { recordSeed } = await import(pathToFileURL(join(FIELD_PLAN, "tests/random/record-model.mjs")).href);

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
};

// app/ を配る。Service Worker（sw.js）は返さない（入ると、回ごとに前の回の中身を配ることがある）
let server = null;
async function origin() {
  if (!server) {
    server = createServer((request, response) => {
      const path = normalize(decodeURIComponent(new URL(request.url, "http://localhost").pathname)).replace(/^[\\/]+/, "") || "index.html";
      try {
        if (path === "sw.js" || path.startsWith("..")) {
          throw new Error("配らない");
        }
        const body = readFileSync(join(APP, path));
        response.writeHead(200, { "content-type": TYPES[extname(path)] ?? "application/octet-stream", "cache-control": "no-store" });
        response.end(body);
      } catch {
        response.writeHead(404);
        response.end();
      }
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    // 回し終えたら、node が終われるように
    server.unref();
  }
  return `http://127.0.0.1:${server.address().port}`;
}

// 上の帯（タブ）が出るまで待つ。起動の途中で styles.css を読み直すので、読み終わるのも待つ
export async function ready(page, { timeout = 30000, soft = false } = {}) {
  try {
    await page.locator("#viewTabs:not([hidden])").waitFor({ timeout });
    await page.waitForFunction(() => Boolean(document.querySelector('link[href^="./styles.css"]')?.sheet), null, { timeout });
  } catch (error) {
    if (!soft) {
      throw error;
    }
  }
}

// データの写し。ローカルの保存の中身のうち、表（行の並び）だけ
export const snapshot = (page) =>
  page.evaluate((key) => {
    try {
      const data = JSON.parse(localStorage.getItem(key));
      return data ? Object.fromEntries(Object.entries(data).filter(([, rows]) => Array.isArray(rows))) : null;
    } catch {
      return null;
    }
  }, LOCAL_KEY);

// 新しい文脈で、作り物のデータを入れてから開く。init は、ページを開くたびにアプリの前に流すスクリプト
export async function fresh(browser, { init } = {}) {
  const base = await origin();
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: "ja-JP", timezoneId: "Asia/Tokyo", serviceWorkers: "block" });
  await context.route("**/*", (route) => (new URL(route.request().url()).origin === base ? route.continue() : route.abort()));
  if (init) {
    await context.addInitScript(init);
  }
  const page = await context.newPage();
  const watcher = watchPage(page);
  // 同じ出どころのアプリではない画面で、データを入れてから開く
  await page.goto(`${base}/config.js`, { waitUntil: "load" });
  await page.evaluate(([key, value]) => {
    localStorage.clear();
    localStorage.setItem(key, value);
  }, [LOCAL_KEY, JSON.stringify(recordSeed())]);
  await page.goto(`${base}/index.html?local=1&strict=1`, { waitUntil: "load" });
  await ready(page);
  return { context, page, watcher };
}

export function version() {
  return execFileSync("git", ["-C", FIELD_PLAN, "log", "-1", "--format=%h %cs"], { encoding: "utf8" }).trim();
}

export default {
  name: "field_plan",
  description: "A farm planning app in Japanese: fields, blocks, beds, crop schedules and work records. You only know what the screen shows.",
  goals: GOALS,
  fresh,
  ready,
  snapshot,
  undo: { undo: "Control+z", redo: "Control+y" },
  version,
};
