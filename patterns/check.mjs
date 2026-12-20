// 画面の作りの確かめ。patterns/pages.mjs のページを手元のサーバーで出し、道具と同じ部品（読む: screenForChoice、
// 押す・打つ: perform、指摘: watchPage）で、人の手の順をたどる。直す前に、どこで止まるかを見るためのもの（Jev は呼ばない）。
//   node patterns/check.mjs [id,id,...]
// ページごとに、最初に止まった手と、その訳を出す:
//   見えない:   部品が要素の表にない（Jev には見えない）
//   押せない扱い: 要素の表にはあるが、押せない（覆われた・見えない）として候補から外れた
//   指せない:   押そうとして、部品を指せなかった（tool-miss）
//   失敗:       押す・打つが失敗した
//   効かない:   手は通ったが、思った結果（#status の文）にならなかった
//   届かない:   通知（status・alert・log）が、道具の読んだ画面になかった（Jev に知らせが届かない）
//   出てしまう: 押せないはずの部品が、候補に出た
// 手のあいだの指摘（例外、input-changed など）も出す（取り違えがないか）
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import { perform } from "../src/act.mjs";
import { launch } from "../src/browser.mjs";
import { watchPage } from "../src/invariants.mjs";
import { screenForChoice } from "../src/screen.mjs";
import { PATTERNS } from "./pages.mjs";

const WAIT = { quiet: 300 };
const STEP_LIMIT = 20000;

function serve(handler) {
  const server = createServer(handler);
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}

const urlOf = (server) => `http://127.0.0.1:${server.address().port}`;

// 道具が読んだ要素から、手の部品を探す。role を省けば名前だけで、name を省けば役割だけで探す。ordinal は、合う部品の
// 何番目か（0 から。省くと最初）
const find = (screen, { role, name, ordinal = 0 }) => screen.elements.filter((e) => (!role || e.role === role) && (name === undefined || e.name === name))[ordinal];

// どれかのフレームの #status の文
async function statusText(page) {
  for (const frame of page.frames()) {
    const text = await frame.evaluate(() => document.getElementById("status")?.textContent ?? null).catch(() => null);
    if (text) return text;
  }
  return "";
}

const near = (screen) =>
  screen.elements
    .slice(0, 12)
    .map((e) => `${e.role} "${e.name ?? ""}"${e.operations.length ? "" : "（候補外）"}`)
    .join("、");

async function checkPattern(browser, pattern, bases) {
  const context = await browser.newContext({ viewport: { width: 1000, height: 700 } });
  const page = await context.newPage();
  const watcher = watchPage(page);
  const opened = [];
  context.on("page", (p) => opened.push(p.url()));
  const dialogs = [];
  // 窓に答えるのは道具（watchPage）。ここは記録だけ
  page.on("dialog", (d) => dialogs.push(`${d.type()} "${d.message()}"`));
  const result = { id: pattern.id, name: pattern.name, verdict: "通った", detail: "", findings: [], notes: [] };
  try {
    await page.goto(`${bases.main}/${pattern.id}/`, { waitUntil: "load" });
    let screen = await screenForChoice(page, WAIT);
    for (const [i, step] of pattern.steps.entries()) {
      const where = `${i + 1} 手目`;
      if (step.status !== undefined) {
        const text = await statusText(page);
        if (text !== step.status) {
          return { ...result, verdict: "効かない", detail: `${where}: #status は "${text}"（思った文は "${step.status}"）` };
        }
        continue;
      }
      if (step.heard !== undefined) {
        if (!screen.statuses.some((s) => s.includes(step.heard))) {
          return { ...result, verdict: "届かない", detail: `${where}: 読んだ通知は [${screen.statuses.map((s) => `"${s}"`).join("、")}]（思った文は "${step.heard}"）` };
        }
        continue;
      }
      const element = find(screen, step);
      if (step.offered === false) {
        if (element && element.operations.length) {
          return { ...result, verdict: "出てしまう", detail: `${where}: ${element.role} "${element.name}" が候補に出た（押せないはずの部品）` };
        }
        continue;
      }
      const label = `${step.role ?? "（役割なし）"} "${step.name ?? ""}"`;
      if (!element) {
        return { ...result, verdict: "見えない", detail: `${where}: ${label} が要素の表にない。読めた要素: ${near(screen) || "なし"}` };
      }
      if (!element.operations.includes(step.op)) {
        const why = element.covered ? "覆われている" : element.invisible ? "見えない" : element.disabled ? "押せない（disabled）" : `できる操作は ${element.operations.join("・") || "なし"}`;
        return { ...result, verdict: "押せない扱い", detail: `${where}: ${label} は候補外（${why}）` };
      }
      const outcome = await Promise.race([
        perform(page, screen, { op: step.op, target: { element, ...(step.value === undefined ? {} : { value: step.value }) } }),
        new Promise((resolve) => setTimeout(() => resolve(`failed: ${STEP_LIMIT / 1000} 秒で終わらない`), STEP_LIMIT)),
      ]);
      if (outcome === "tool-miss") {
        return { ...result, verdict: "指せない", detail: `${where}: ${label} を指せなかった` };
      }
      if (outcome !== "ok") {
        return { ...result, verdict: "失敗", detail: `${where}: ${label}: ${outcome.slice(0, 200)}` };
      }
      screen = await screenForChoice(page, WAIT);
    }
    return result;
  } catch (error) {
    return { ...result, verdict: "止まった", detail: error.message.split("\n")[0].slice(0, 200) };
  } finally {
    result.findings = watcher.drain().map((f) => `${f.kind}: ${f.detail.slice(0, 120)}`);
    if (opened.length) result.notes.push(`新しいタブが開いた: ${opened.join("、")}`);
    if (dialogs.length) result.notes.push(`ブラウザーの窓: ${dialogs.join("、")}`);
    await context.close();
  }
}

let bases = {};
const handler = (cross) => (req, res) => {
  const [, id, ...rest] = new URL(req.url, "http://x").pathname.split("/");
  const path = `/${rest.join("/")}`;
  const pattern = PATTERNS.find((p) => p.id === id);
  const page = pattern?.pages[path];
  const html = typeof page === "string" ? page : page?.html;
  if (!html || Boolean(page?.cross) !== cross) {
    res.writeHead(id === "favicon.ico" ? 204 : 404);
    res.end();
    return;
  }
  // ページの中のパス（"/form" など）は、ページごとの場所に直す。別の出どころは CROSS
  const fixed = html.replace(/(src|href)="CROSS\//g, `$1="${bases.cross}/${id}/`).replace(/(src|href)="\/(?!\/)/g, `$1="/${id}/`);
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(fixed);
};

// ids のページ（なければ全部）を確かめ、ページごとの結果を返す。each(r) は 1 ページ終えるごとに呼ぶ
export async function checkPatterns(browser, ids, each = () => {}) {
  const patterns = PATTERNS.filter((p) => !ids || ids.includes(p.id));
  const main = await serve(handler(false));
  const cross = await serve(handler(true));
  bases = { main: urlOf(main), cross: urlOf(cross) };
  const results = [];
  try {
    for (const pattern of patterns) {
      const r = await checkPattern(browser, pattern, bases);
      results.push(r);
      each(r);
    }
  } finally {
    main.close();
    cross.close();
  }
  return results;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const browser = await launch();
  try {
    const results = await checkPatterns(browser, process.argv[2]?.split(","), (r) => {
      console.log(`${r.verdict === "通った" ? "○" : "×"} ${r.id}（${r.name}）: ${r.verdict}${r.detail ? ` — ${r.detail}` : ""}`);
      for (const n of r.notes) console.log(`    ・${n}`);
      for (const f of r.findings) console.log(`    ! ${f}`);
    });
    console.log(`\n${results.filter((r) => r.verdict === "通った").length} / ${results.length} 通った`);
  } finally {
    await browser.close();
  }
}
