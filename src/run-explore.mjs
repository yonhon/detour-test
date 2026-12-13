// 広く探す（README.md の「広く探す」）。目的を持たず、決めた時間のあいだ、でたらめな手を速く続けて壊れを探す。
// Bombadil に倣う（2026-12-13、field_plan で 10 分に約 11,000 手押し、detour のでたらめが 12 回で見つけなかった例外を
// 5 種類見つけた）:
//   - 手に、ブラウザーの戻る・進むと、でたらめな文字・境目の値・目的の値（values）を打つ手を混ぜる（src/explore.mjs）
//   - 画面が落ち着くのを待つ時間を短くする（--quiet）
// Bombadil と違うところ:
//   - 区切り（--segment 手）ごとに開き直し、区切りを 1 回ずつ、記録の再生（replay）と返事の時期の確かめ（check-timing）に
//     渡せる形で記録する。check-timing は、それまでの区切りに出ていない書き込みの手を含む区切りだけを、その手までに切って
//     使う（src/run-timing.mjs の pickRuns）
//   - 1 つおきの区切りで、寄り道の確かめ（読み直し、元に戻す、窓のキャンセル）とデータの写しも見る。寄り道は道筋を変えるので、
//     その区切りは check-timing には使わない
//   - 壊れが出たら、その区切りの手を縮め、縮めた並びを人の速さ（画面が落ち着くのを既定どおり待つ）でも流して、速いときだけ
//     出るのかを分ける（field_plan の Bombadil の例外 5 種類のうち 3 つは、人の速さでは起こせなかった）
// コマンドは detour.mjs。Jev は呼ばない（キーは要らない）。
//   --minutes  探す時間（分。既定 10）。縮める時間は入らない
//   --steps    手の数の上限（全部の区切りを合わせて。既定はなし）
//   --segment  区切りの手の数（既定 40）
//   --seed     乱数の種（既定 1）
//   --quiet    画面が落ち着いたとみるまでのミリ秒（既定 200。src/screen.mjs の settle は 750）
//   --detour   確かめる区切りで、寄り道する手の割合（既定 0.2）
//   --shrink   1 つの壊れを縮めるときに試す回数の上限（既定 20。0 で縮めない）
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { perform } from "./act.mjs";
import { apiOriginsOf, appInfo, openFor, snapshotOf } from "./app.mjs";
import { launchFor } from "./browser.mjs";
import { actionSpace, actionText } from "./decide.mjs";
import { pickDetour, runDetour } from "./detour.mjs";
import { isWrite, markNovel, pickAction, shrink, signatureOf, valuePool } from "./explore.mjs";
import { KINDS, breakReport, breakTally, diffSnapshots } from "./invariants.mjs";
import { randomOf } from "./random.mjs";
import { actOf, choiceOf, masked, shapeHash } from "./replay.mjs";
import { screenForChoice } from "./screen.mjs";

const isBreak = (finding) => KINDS[finding.kind] === "break";
const firstLine = (error) => error.message.replace(/\x1b\[[0-9;]*m/g, "").split("\n")[0];
const originOf = (url) => {
  try {
    return new URL(url).origin;
  } catch {
    return "null";
  }
};

// 書き込みとみる問い合わせ（アプリの出どころと apiOrigins への xhr・fetch の、GET などでないもの）を、手ごとに数える。
// 返事が届いたものだけ（アプリの部品が止めた問い合わせは、書き込みではない）
function countWrites(page, extra) {
  let n = 0;
  page.on("requestfinished", (request) => {
    if ((request.resourceType() === "xhr" || request.resourceType() === "fetch") && isWrite(request.method())) {
      const origin = originOf(request.url());
      if (origin === originOf(page.url()) || extra.includes(origin)) {
        n += 1;
      }
    }
  });
  return {
    take() {
      const out = n;
      n = 0;
      return out;
    },
  };
}

// 戻る・進むの行き先があるか（Chrome の Navigation API。同じ出どころの行き先だけを数える）
const navOf = (page) =>
  page.evaluate(() => (window.navigation ? { back: navigation.canGoBack, forward: navigation.canGoForward } : { back: history.length > 1, forward: false })).catch(() => ({ back: false, forward: false }));

// 区切りを 1 つ流す。返すのは記録の回の形（src/run-trial.mjs と同じ。driver は explore、goal は null）
async function segment(app, browser, n, o) {
  const { context, page, watcher } = await openFor(app, browser, null);
  const writes = countWrites(page, o.api);
  const steps = [];
  const findings = [];
  const collect = (step, found) => findings.push(...found.map((f) => ({ step, ...f })));
  let screen = await screenForChoice(page, o.wait);
  const origin = originOf(page.url());
  const run = { app: o.info, driver: "explore", goal: null, run: n, result: "explored", ...(o.checked ? { checked: true } : {}), start: screen.hash, startShape: shapeHash(screen.path, screen.tree), startTree: masked(screen.tree), steps, findings };
  let data = o.checked ? await snapshotOf(app, page) : null;
  let lastChange = null;
  writes.take();
  collect(0, watcher.drain());
  const after = async (entry) => {
    screen = await screenForChoice(page, o.wait);
    const w = writes.take();
    collect(entry.step, watcher.drain());
    steps.push({ ...entry, changed: screen.hash !== entry.before, screen: screen.hash, shape: shapeHash(screen.path, screen.tree), ...(w ? { writes: w } : {}), ...(screen.settled ? {} : { unsettled: true }) });
    delete steps.at(-1).before;
  };
  try {
    for (let step = 1; step <= o.limit && Date.now() < o.deadline; step += 1) {
      const before = screen.hash;
      if (o.checked && o.random() < o.detourRate) {
        // 寄り道の random の手が打つ値は、目的の値（src/decide.mjs の actionSpace）
        const space = actionSpace(screen, o.pool);
        const pick = await pickDetour(app, page, screen, space, lastChange, o.random);
        const act = pick.choice ? actOf(pick.choice, screen.elements) : undefined;
        const d = await runDetour(page, app, screen, pick, data, lastChange);
        data = d.data;
        lastChange = d.lastChange;
        collect(step, d.findings);
        await after({ step, before, chosen: d.label, ...(act ? { act } : {}), detour: pick.kind, outcome: d.outcome });
      } else {
        const choice = pickAction(o.random, screen, await navOf(page), o.pool);
        if (!choice) {
          break;
        }
        const act = actOf(choice, screen.elements);
        const outcome = await perform(page, screen, choice);
        await after({ step, before, chosen: actionText(choice), act, outcome });
        if (o.checked) {
          const next = await snapshotOf(app, page);
          if (data !== null && next !== null && diffSnapshots(data, next) !== null) {
            lastChange = { label: actionText(choice), before: data, after: next };
          }
          data = next;
        }
      }
      // アプリの外へ出たら（外へのリンクなど）、戻る。戻る手として記録する（再生でも同じく戻る）
      if (originOf(page.url()) !== origin) {
        step += 1;
        await page.goBack({ timeout: 5000 }).catch(() => {});
        await after({ step, before: screen.hash, chosen: "press the browser's Back (left the app)", act: { op: "back" }, outcome: "ok" });
        if (originOf(page.url()) !== origin) {
          break;
        }
      }
    }
  } catch (error) {
    run.error = firstLine(error);
  }
  collect(steps.length, watcher.drain());
  await context.close();
  return run;
}

// 手の並びを新しく開いて流し、sig の指摘が出たかを見る。wait は画面の待ち（速い待ちか、人の速さの {}）。
// 返すのは { ok, findings }。対象が見つからない手があれば、出なかったとみる
async function reproduces(app, browser, steps, sig, wait) {
  const { context, page, watcher } = await openFor(app, browser, null);
  const checked = steps.some((step) => step.detour);
  const found = [];
  const hit = () => found.some((f) => signatureOf(f) === sig);
  try {
    let data = checked ? await snapshotOf(app, page) : null;
    let lastChange = null;
    let screen = await screenForChoice(page, wait);
    found.push(...watcher.drain());
    for (const step of steps) {
      if (hit()) {
        break;
      }
      const choice = step.act ? choiceOf(step.act, screen.elements) : null;
      if (step.act && !choice) {
        break;
      }
      if (step.detour) {
        const d = await runDetour(page, app, screen, { kind: step.detour, choice }, data, lastChange);
        data = d.data;
        lastChange = d.lastChange;
        found.push(...d.findings);
      } else {
        await perform(page, screen, choice);
      }
      screen = await screenForChoice(page, wait);
      found.push(...watcher.drain());
      if (checked && !step.detour) {
        const next = await snapshotOf(app, page);
        if (data !== null && next !== null && diffSnapshots(data, next) !== null) {
          lastChange = { label: step.chosen, before: data, after: next };
        }
        data = next;
      }
    }
  } catch {
    // 道具の誤りで止まった並びは、出なかったとみる
  } finally {
    found.push(...watcher.drain());
    await context.close();
  }
  return { ok: hit(), findings: found };
}

// 壊れの指摘ごとに、区切りの手を縮め、人の速さでも出るかを見る。同じ見分けの指摘と、同じ区切りの同じ手の指摘（元に戻すと
// やり直すの指摘は、1 つの確かめで一緒に出る）は、最初の 1 つだけ縮める。返すのは縮めた回の並びと言葉
async function shrinkBreaks(app, browser, runs, o) {
  const done = new Set();
  const shrunk = [];
  const lines = [];
  for (const run of runs) {
    let suffix = 0;
    for (const f of run.findings.filter(isBreak)) {
      const sig = signatureOf(f);
      const at = `${run.run}@${f.step}`;
      if (done.has(sig) || done.has(at)) {
        continue;
      }
      done.add(sig);
      done.add(at);
      const where = `区切り ${run.run} の ${f.step} 手目`;
      if (f.step === 0) {
        lines.push(`- ${sig}: ${where}（開いただけで出た）`);
        continue;
      }
      const prefix = run.steps.filter((step) => step.step <= f.step);
      const first = await reproduces(app, browser, prefix, sig, o.wait);
      if (!first.ok) {
        lines.push(`- ${sig}: ${where}。同じ ${prefix.length} 手を流し直しても出なかった（その回だけ。縮めない）`);
        continue;
      }
      const { items, tries } = await shrink(prefix, async (list) => (await reproduces(app, browser, list, sig, o.wait)).ok, o.budget);
      const fast = await reproduces(app, browser, items, sig, o.wait);
      const human = await reproduces(app, browser, items, sig, {});
      const steps = items.map((step, i) => ({ ...step, step: i + 1 }));
      suffix += 1;
      const id = `${run.run}m${suffix > 1 ? suffix : ""}`;
      shrunk.push({ ...run, run: id, steps, findings: fast.findings.map((x) => ({ step: steps.length, ...x })), shrunk: { from: run.run, step: f.step, finding: sig, tries: tries + 3, humanPace: human.ok } });
      lines.push(`- ${sig}: ${where} → ${items.length} 手に縮めた（${tries + 3} 回流した）。人の速さでも${human.ok ? "出る" : "出ない（速いときだけ）"}。記録の回 ${id}`);
      lines.push(...steps.map((step) => `    ${step.step}. ${step.chosen}`));
    }
  }
  return { shrunk, lines };
}

// 広く探す。args は src/args.mjs の parseArgs の形。out があれば記録を runs/explore-<時刻>.json に置く。返すのは
// { runs（区切りと縮めた回）, breaks }
export async function runExplore(app, args, { out } = {}) {
  const minutes = Number(args.minutes ?? 10);
  const total = args.steps === undefined ? Infinity : Number(args.steps);
  const size = Number(args.segment ?? 40);
  const seed = Number(args.seed ?? 1);
  const wait = { quiet: Number(args.quiet ?? 200), interval: 50, timeout: 4000 };
  const detourRate = Number(args.detour ?? 0.2);
  const budget = Number(args.shrink ?? 20);
  const pool = valuePool(app);
  const api = apiOriginsOf(app);
  const browser = await launchFor(app);
  const info = await appInfo(app);
  const runs = [];
  const seen = new Set();
  const shapes = new Set();
  const file = out ? join(out, `explore-${new Date().toISOString().replace(/[:.]/g, "-")}.json`) : null;
  const save = (list) => file && writeFileSync(file, JSON.stringify(list, null, 1));
  const begun = Date.now();
  const deadline = begun + minutes * 60000;
  let used = 0;
  let result;
  try {
    for (let n = 1; Date.now() < deadline && used < total; n += 1) {
      const checked = n % 2 === 0;
      const run = await segment(app, browser, n, { info, api, pool, wait, checked, detourRate, deadline, limit: Math.min(size, total - used), random: randomOf(seed * 100000 + n) });
      used += run.steps.length;
      const novel = markNovel(run.steps, seen);
      if (novel.length) {
        run.novel = novel;
      }
      run.steps.forEach((step) => shapes.add(step.shape));
      runs.push(run);
      save(runs);
      const breaks = run.findings.filter(isBreak).length;
      const written = run.steps.filter((step) => step.writes).length;
      console.log(`区切り ${n}${checked ? "（確かめる）" : ""}: ${run.steps.length} 手、書き込み ${written} 手（新しい ${novel.length}）、壊れ ${breaks}${run.error ? `、道具の誤りで止まった: ${run.error}` : ""}`);
      if (run.steps.length === 0 && run.error) {
        break;
      }
    }
    const seconds = (Date.now() - begun) / 1000;
    console.log(`\n${runs.length} 区切り、${used} 手、${Math.round(seconds)} 秒（1 秒に ${(used / seconds).toFixed(1)} 手）、手のあとの画面の形 ${shapes.size} 種`);
    console.log(`新しい書き込みを含む区切り（check-timing が使う）: ${runs.filter((r) => r.novel).length}`);
    console.log(`${breakTally(runs)}\n${breakReport(runs)}`);
    const { shrunk, lines } = budget > 0 ? await shrinkBreaks(app, browser, runs, { wait, budget }) : { shrunk: [], lines: [] };
    if (lines.length) {
      console.log(`\n縮めた壊れ:\n${lines.join("\n")}`);
    }
    result = { runs: [...runs, ...shrunk], breaks: runs.flatMap((r) => r.findings.filter(isBreak)) };
  } finally {
    await browser.close();
    save(result?.runs ?? runs);
    if (file) {
      console.log(`記録: ${file}`);
    }
  }
  return result;
}
