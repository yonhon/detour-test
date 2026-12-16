// Grocy のアプリの部品（src/app.mjs の決まり）。Docker のイメージ bbx0/grocy を demo モード（GROCY_MODE=demo）で動かす。
// demo モードはログインがなく、DB を作るときに作り物のデータ（品目 29、場所 5、家事 6 など）を作る。
// データを作るときに、品目の写真を releases.grocy.info から取ってくる（1 回 1〜2 分かかる）。回ごとにコンテナを作り直すと、
// そのたびに外のサーバーから取るので、コンテナは 1 つを使い続け、最初に作った DB をコンテナの中に控え、回ごとに書き戻して
// 同じデータに戻す（2026-12-13）。コンテナは回し終えても残す。止めるときは docker rm -f detour-grocy。
// コマンドは detour.mjs の --app trials/grocy/app.mjs
import { execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { watchPage } from "../../src/invariants.mjs";
import { baseOf, GOALS, setBase } from "./goals.mjs";

export const APP_URL = "http://127.0.0.1:8080";
const IMAGE = "bbx0/grocy:latest";
const CONTAINER = "detour-grocy";

const docker = (...args) => execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

const DB = "/data/grocy_en.db";
const SEED = "/tmp/detour-seed.db";
const sh = (script) => docker("exec", "-u", "www-data", CONTAINER, "sh", "-c", script);

const running = () => {
  try {
    return docker("inspect", "-f", "{{.State.Running}}", CONTAINER) === "true";
  } catch {
    return false;
  }
};

const seeded = () => {
  try {
    sh(`[ -f ${SEED} ]`);
    return true;
  } catch {
    return false;
  }
};

// 控えのあるコンテナが動いていれば、控えた DB を書き戻す（PHP は要求ごとに DB を開くので、回のあいだに書き戻せば、次の
// 要求から元のデータになる）。なければコンテナを作り直し、できたばかりの DB を控える（控えのないコンテナは、手で触って
// データが変わっているかもしれないので使わない）
async function reset() {
  if (!running() || !seeded()) {
    try {
      docker("rm", "-f", CONTAINER);
    } catch {
      // まだない
    }
    docker("run", "-d", "--rm", "--name", CONTAINER, "-p", "127.0.0.1:8080:8080", "-e", "GROCY_MODE=demo", IMAGE);
    await up();
    sh(`cp ${DB} ${SEED}`);
  }
  await up();
  sh(`cp ${SEED} ${DB} && rm -f ${DB}-wal ${DB}-shm ${DB}-journal`);
}

// API が答えるまで待つ（初めての立ち上げは、データを作るので 1〜2 分）
async function up() {
  for (let i = 0; i < 360; i++) {
    try {
      const response = await fetch(`${APP_URL}/api/system/info`);
      if (response.ok) {
        return;
      }
    } catch {
      // まだ立ち上がっていない
    }
    await sleep(500);
  }
  throw new Error(`Grocy が立ち上がりません（${APP_URL}）`);
}

// 横のメニューが出るまで待つ
export async function ready(page, { timeout = 30000, soft = false } = {}) {
  try {
    await page.getByRole("link", { name: "Stock overview" }).first().waitFor({ timeout });
  } catch (error) {
    if (!soft) {
      throw error;
    }
  }
}

// データの写し。demo モードは API にキーが要らないので、ページから同じ出どころの API で表を読む
const TABLES = ["products", "stock", "stock_log", "locations", "shopping_list", "chores", "chores_log", "batteries", "tasks", "recipes", "meal_plan", "equipment"];
export const snapshot = (page) =>
  page.evaluate(async (tables) => {
    try {
      // 表を並べて読む（通信に遅れを入れた回で、1 つずつ読むと表の数だけ待つ）
      const responses = await Promise.all(tables.map((table) => fetch(`/api/objects/${table}`)));
      if (responses.some((response) => !response.ok)) {
        return null;
      }
      const rows = await Promise.all(responses.map((response) => response.json()));
      return Object.fromEntries(tables.map((table, i) => [table, rows[i]]));
    } catch {
      return null;
    }
  }, TABLES);

// init は、ページ（と iframe）を開くたびに、アプリの前に流すスクリプト（named.mjs が名前を補うのに使う）
export async function fresh(browser, { init } = {}) {
  await reset();
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: "en-US", timezoneId: "Asia/Tokyo" });
  if (init) {
    await context.addInitScript(init);
  }
  const page = await context.newPage();
  const watcher = watchPage(page);
  await page.goto(APP_URL, { waitUntil: "load", timeout: 60000 });
  await ready(page);
  // 目的の判定は、この回で足された行だけを見る（goals.mjs）
  setBase(await baseOf(page));
  return { context, page, watcher };
}

export function version() {
  return docker("image", "inspect", IMAGE, "--format", "{{index .Config.Labels \"org.opencontainers.image.version\"}} {{.Id}}").replace(/sha256:(\w{12})\w*/, "$1");
}

export default {
  name: "grocy",
  description: "A household groceries and stock management app in the browser. You only know what the screen shows.",
  goals: GOALS,
  fresh,
  ready,
  snapshot,
  version,
  // fresh が開くたびに、初めに取っておいた DB を書き戻す（reset）
  resets: true,
};
