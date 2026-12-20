// Jev を使う前の下見の本体（数えてまとめるのは src/survey.mjs）。でたらめの手で画面を回り、名前のない部品・押し損ね・
// 指せない部品・覆われた部品・画面の種類を数えて、この道具の試しがそのアプリで成り立つかの見立てを出す。Jev は呼ばない。
// コマンドは verify fit（detour.mjs。前の survey。README.ja.md の「下見」）。
//   --runs は回数（既定 5）、--steps は 1 回の手の数（既定 15）、--seed は乱数の種（既定 1）、
//   --checks は、覆われたと見て外した部品を試し押しで確かめる数（既定 30）
// 入力欄に入れる値は、アプリの目的の値（goals の values）を全部使う。回の途中で行き詰まっても止めない（画面を回るのが目的）。
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { perform } from "./act.mjs";
import { appInfo } from "./app.mjs";
import { launchFor } from "./browser.mjs";
import { actionSpace, actionText, flatActions } from "./decide.mjs";
import { randomOf } from "./random.mjs";
import { shapeHash } from "./replay.mjs";
import { locate, screenForChoice, settle } from "./screen.mjs";
import { label, surveyReport, surveyTally, unnamedKey, unnamedOf } from "./survey.mjs";
import { t } from "./i18n.mjs";

// 名前のない部品の HTML の様子（直す所を探す手がかり）。ページの中で動くので、外の名前を使わない
const hintOf = (el) => {
  const own = (node) => (node ? node.getAttribute("data-testid") : null);
  const svg = el.querySelector("svg");
  // 文字のアイコン（Font Awesome の <i class="fa-solid fa-utensils">）は、アイコンの名の class を読む
  const glyph = svg ? null : el.querySelector("i[class], span[class*=icon]");
  const icon = svg
    ? (svg.querySelector("title")?.textContent || svg.querySelector("use")?.getAttribute("href") || svg.getAttribute("data-icon") || svg.getAttribute("class") || "svg").slice(0, 60)
    : glyph
      ? glyph.getAttribute("class").split(/\s+/).filter((c) => /^(fa|bi|icon|mdi)-/.test(c) && !/^fa-(solid|regular|light|brands|fw|lg|sm)$/.test(c)).join(" ").slice(0, 60) || null
      : null;
  // 吹き出しの文字。Bootstrap のツールチップは、title を data-original-title（5 は data-bs-original-title）へ移して空にする
  // （名前にならない）。2026-12-13、Grocy の表のボタンがそうだった
  const titleOf = (node) =>
    node ? node.getAttribute("title") || node.getAttribute("data-original-title") || node.getAttribute("data-bs-original-title") || null : null;
  // 近くの文字（どの行・どの欄の部品か）。祖先を 4 段までたどり、最初に文字のある祖先の文字
  let near = null;
  for (let p = el.parentElement, i = 0; p && i < 4 && !near; p = p.parentElement, i += 1) {
    near = (p.innerText ?? "").trim().replace(/\s+/g, " ").slice(0, 40) || null;
  }
  return {
    testid: own(el) ?? own(el.parentElement),
    // 中の要素の title も見る（Actual の日付の送りボタンは、中の div に title="Today" があり、名前にはなっていない）
    title: titleOf(el) ?? titleOf(el.querySelector("[title], [data-original-title], [data-bs-original-title]")),
    icon,
    text: (el.textContent ?? "").trim().slice(0, 40) || null,
    near,
    html: el.outerHTML.replace(/\s+/g, " ").slice(0, 160),
  };
};

// 名前のない部品は、ページで数えた数が木と違うと指せない（src/screen.mjs の locate）。そのときは手がかりなし
async function hint(screen, element) {
  const loc = await locate(screen, element);
  return loc ? loc.evaluate(hintOf, null, { timeout: 2000 }).catch(() => null) : null;
}

// 下見をする。args は src/args.mjs の parseArgs の形。out は記録を置くフォルダー。返すのはまとめ（src/survey.mjs の surveyTally）
export async function runSurvey(app, args, { out }) {
  const RUNS = Number(args.runs ?? 5);
  const LIMIT = Number(args.steps ?? 15);
  const SEED = Number(args.seed ?? 1);
  const values = [...new Set(Object.values(app.goals).flatMap((goal) => goal.values ?? []))];
  const info = await appInfo(app);
  const browser = await launchFor(app);
  const CHECKS = Number(args.checks ?? 30);
  const steps = [];
  const errors = [];
  const checked = new Set(); // 試し押しで確かめた部品（呼び名）
  try {
    for (let run = 1; run <= RUNS; run += 1) {
      const random = randomOf(SEED * 1000 + run * 100);
      const { context, page } = await app.fresh(browser, {});
      const hints = new Map(); // 同じ画面の同じ部品は、HTML を 1 度だけ読む
      try {
        for (let step = 1; step <= LIMIT; step += 1) {
          const screen = await screenForChoice(page);
          const shape = shapeHash(screen.path, screen.tree);
          const unnamed = [];
          for (const element of unnamedOf(screen.elements)) {
            const at = `${shape} ${element.frame ?? ""}|${element.role} ${element.nth}`;
            if (!hints.has(at)) {
              hints.set(at, await hint(screen, element));
            }
            const h = hints.get(at);
            unnamed.push({ key: unnamedKey(screen.path, element.role, h), role: element.role, hint: h });
          }
          // 覆われたと見て外した部品を、Playwright の試し押し（押さずに、押せるかだけを見る）で確かめる。同じ部品は 1 度だけ、
          // 1 手に 2 個まで、全部で CHECKS 個まで（押せない部品は待ち切れるまで待つので、時間がかかる）
          const coveredChecks = [];
          for (const element of screen.elements.filter((e) => e.covered && !checked.has(label(e))).slice(0, 2)) {
            if (checked.size >= CHECKS) break;
            checked.add(label(element));
            const loc = await locate(screen, element);
            const clickable = loc ? await loc.click({ trial: true, timeout: 1500 }).then(() => true, () => false) : null;
            coveredChecks.push({ label: label(element), clickable });
          }
          if (coveredChecks.length) {
            // 試し押しはマウスを動かすので、隅へ戻す（マウスが載ると出る部品で、手を選んだ画面とずれないように）
            const size = page.viewportSize();
            await page.mouse.move(size ? size.width - 1 : 0, 0);
          }
          const flat = flatActions(actionSpace(screen, values));
          const picked = flat[Math.floor(random() * flat.length)];
          const choice = { op: picked.op, target: picked.target };
          const outcome = await perform(page, screen, choice);
          steps.push({
            run,
            step,
            path: screen.path,
            shape,
            usable: screen.elements.filter((e) => e.operations.length).length,
            present: screen.elements.filter((e) => !e.invisible).map(label),
            covered: screen.elements.filter((e) => e.covered).map(({ role, name }) => ({ role, name })),
            invisible: screen.elements.filter((e) => e.invisible).length,
            unreadFrames: screen.unreadFrames ?? 0,
            unnamed,
            coveredChecks,
            op: choice.op,
            chosen: actionText(choice),
            outcome,
          });
          await settle(page);
        }
      } catch (error) {
        // 道具の誤り（待ち切れ、読み取りの失敗）。その回はそこまでにして、残りの回は流す
        errors.push(t("survey.runError", { run, reason: error.message.split("\n")[0] }));
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
  const tally = surveyTally(steps);
  console.log(surveyReport(tally, info));
  if (errors.length) {
    console.log(`\n${t("survey.stopped", { errors })}`);
  }
  const file = join(out, `survey-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  writeFileSync(file, JSON.stringify({ app: info, runs: RUNS, limit: LIMIT, seed: SEED, tally, errors, steps: steps.map(({ present, ...s }) => s) }, null, 1));
  console.log(t("common.record", { file }));
  return tally;
}
