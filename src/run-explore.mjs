// 広く探す（README.ja.md の「広く探す」）。目的を持たず、決めた時間のあいだ、でたらめな手を続けて異常を探す。
// Bombadil に倣う（2026-12-13、field_plan で 10 分に約 11,000 手押し、detour のでたらめが 12 回で見つけなかった例外を
// 5 種類見つけた。Bombadil は画面が落ち着くのを待たず、押せるかも確かめずに座標を押す。そのかわり、記録の再生は「成功するとは
// 限らない」とし、データの確かめはせず、速いときだけ出る異常も見分けない）:
//   - 手に、ブラウザーの戻る・進むと、でたらめな文字・境目の値・目的の値（values）を打つ手を混ぜる（src/explore.mjs）
//   - 2 つの段に分ける。先に速い区切りだけを --minutes 分（Bombadil の 10 分と比べられる）、そのあと、ふつうと確かめる区切りを
//     交互に --settled-minutes 分。速い区切りの手の並びは、あとの段の道筋にしないので、順番は結果を変えない
//     速い区切り（--fast-segment 手）: 画面が落ち着くのを待たず、DOM が変わるか --fast-wait ミリ秒たつまで待つだけで次の手を
//       選ぶ。押すときの Playwright の確かめも省く（当たり判定は残す）。例外・5xx などだけを見る
//     ふつうの区切り（--segment 手）: 画面が --quiet ミリ秒変わらなくなるまで待つ。返事の時期の確かめ（replay --late）の道筋に
//       なる。replay --late は、それまでの区切りに出ていない書き込みの手を含む区切りだけを、その手までに切って使う
//       （src/run-timing.mjs の pickRuns）
//     確かめる区切り（--segment 手）: ふつうの区切りに、寄り道の確かめ（読み直し、元に戻す、窓のキャンセル）とデータの写しを
//       足す。寄り道は道筋を変えるので、replay --late には使わない
//   - 区切りごとに開き直し、区切りを 1 回ずつ、記録の再生（replay）に渡せる形で記録する（手の形は trial と同じ）
//   - 異常が出たら、出た手までの並びを、見つけた区切りの速さで流し直して縮める。縮めた並びを人の速さ（画面が落ち着くのを
//     既定どおり待つ）で流し、出なければ replay --late に掛ける（返事を 1 手遅らせる形などで、人の速さのまま、速く押したのと
//     同じ順番を起こす）。分け方は 3 つ: 人の速さでも出る、返事が遅れると出る、速いときだけ
// コマンドは fuzz（detour.mjs。記録の driver は fuzz。2026-12-15 までの記録では explore）。Jev は呼ばない（キーは要らない）。
//   --minutes        速い区切りの段の時間（分。既定 10）。縮める時間は入らない
//   --steps          速い区切りの段の手の数の上限（既定はなし）
//   --settled-minutes ふつうと確かめる区切り（画面が落ち着くのを待つ）の段の時間（分。既定 2。0 で流さない）
//   --settled-steps   その段の手の数の上限（既定はなし）
//   --segment       ふつうと確かめる区切りの手の数（既定 40）
//   --fast-segment  速い区切りの手の数（既定 200）
//   --fast-wait     速い区切りで、手のあとに DOM の変化を待つ上限のミリ秒（既定 50）
//   --seed          乱数の種（既定 1）
//   --quiet         ふつうの区切りで、画面が落ち着いたとみるまでのミリ秒（既定 200。src/screen.mjs の settle は 750）
//   --detour-rate   確かめる区切りで、寄り道する手の割合（既定 0.2）
//   --shrink        1 つの異常を縮めるときに試す回数の上限（既定 20。0 で縮めない）
//   --carry         速い区切りで、データを次の区切りへ持ち越すか（既定 1。0 で区切りごとに初めに戻す。アプリが dump を持つとき
//                   だけ。持ち越した区切りは、始めのデータを記録の回の startData に残し、縮める・再生するときもそれで開く）
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { perform } from "./act.mjs";
import { apiOriginsOf, appInfo, canCarry, openFor, snapshotOf, versionChangedNote, versionWatch } from "./app.mjs";
import { launchFor } from "./browser.mjs";
import { actionSpace, actionText } from "./decide.mjs";
import { navOf, pickDetour, runDetour } from "./detour.mjs";
import { isWrite, markNovel, newMemo, pickAction, shrink, signatureOf, valuePool } from "./explore.mjs";
import { KINDS, breakReport, breakTally, diffSnapshots } from "./invariants.mjs";
import { randomOf } from "./random.mjs";
import { actOf, choiceOf, masked, shapeHash } from "./replay.mjs";
import { runTiming } from "./run-timing.mjs";
import { glance, screenForChoice } from "./screen.mjs";
import { formName } from "./timing.mjs";
import { t } from "./i18n.mjs";

const isBreak = (finding) => KINDS[finding.kind] === "break";
const firstLine = (error) => error.message.replace(/\x1b\[[0-9;]*m/g, "").split("\n")[0];
const originOf = (url) => {
  try {
    return new URL(url).origin;
  } catch {
    return "null";
  }
};

// 区切りの種類。4 つずつくり返す
// 段ごとに、くり返す区切りの種類
const PHASES = [{ kinds: ["fast"] }, { kinds: ["plain", "checked"] }];
const segmentName = (kind) => (kind === "plain" ? "" : t(`explore.segment.${kind}`));

// DOM の変化を数える見張りを、ページに置いたままにする（読み直しやページの移りのあとも置く）。手の前に数を控え、手のあとに
// 数が増えていればすぐ次へ進み、増えていなければ、増えるか ms たつまで待つ（Bombadil と同じく、次の出来事を待つ）。
// 見張りを手のあとに置くと、押した直後の変化を取り逃し、毎回上限まで待っていた（2026-12-13、field_plan で 60 手のうち 52 手。
// 1 手 149 ミリ秒のうち 97 ミリ秒が待ちだった）
const MUTATIONS = () => {
  if (!window.__detourMutations) {
    window.__detourMutations = { count: 0 };
    const start = () => new MutationObserver(() => (window.__detourMutations.count += 1)).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
    if (document.documentElement) {
      start();
    } else {
      document.addEventListener("DOMContentLoaded", start);
    }
  }
};
const watched = new WeakSet();
// 書き換わりの数と、戻る・進むの行き先（navOf と同じ）を、1 回のやりとりで読む。見張りがなければ置く（置いてあるページでは
// 何もしない。ページの CSP が eval を止めても、Playwright が渡す関数は動く）
async function fastState(page) {
  if (!watched.has(page)) {
    watched.add(page);
    await page.addInitScript(MUTATIONS);
  }
  return page
    .evaluate(() => {
      // MUTATIONS を中で呼ぶと、関数の文字列を eval することになる（CSP が止める）ので、同じ置き方をここにも書く
      if (!window.__detourMutations && document.documentElement) {
        window.__detourMutations = { count: 0 };
        new MutationObserver(() => (window.__detourMutations.count += 1)).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
      }
      const nav = window.navigation ? { back: navigation.canGoBack, forward: navigation.canGoForward } : { back: history.length > 1, forward: false };
      return { count: window.__detourMutations?.count ?? null, nav };
    })
    .catch(() => ({ count: null, nav: { back: false, forward: false } }));
}
const nextEvent = (page, since, ms) =>
  page
    .evaluate(
      ([from, limit]) =>
        new Promise((resolve) => {
          const begun = Date.now();
          const check = () => ((window.__detourMutations?.count ?? 0) !== from || Date.now() - begun >= limit ? resolve() : setTimeout(check, 5));
          check();
        }),
      [since, ms],
    )
    .catch(() => {});

// 速さ。look は次の手を選ぶ画面を読む、act は手を行う、nav は戻る・進むの行き先
function paceOf(kind, { wait, fastWait }) {
  if (kind === "fast") {
    // 画面を読んだあとの書き換わりの数と行き先。数は、手を行ったあと次の書き換わりを待つ起点にする（読んでから押すまでの
    // 書き換わりでも待ちは終わるが、そのときは次の手が早まるだけ）
    const state = new WeakMap();
    const since = new WeakMap();
    return {
      look: async (page) => {
        // 控えた数がない（ページが移って見張りが置き直された、など）ときは待たない
        const from = since.get(page);
        if (from !== undefined && from !== null) {
          await nextEvent(page, from, fastWait);
        }
        since.delete(page);
        const screen = await glance(page);
        state.set(page, await fastState(page));
        return screen;
      },
      nav: async (page) => state.get(page)?.nav ?? navOf(page),
      act: async (page, screen, choice) => {
        since.set(page, state.get(page)?.count ?? (await fastState(page)).count);
        state.delete(page);
        return perform(page, screen, choice, { fast: true });
      },
    };
  }
  const w = kind === "human" ? {} : wait;
  return { look: (page) => screenForChoice(page, w), nav: navOf, act: (page, screen, choice) => perform(page, screen, choice) };
}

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


// 区切りを 1 つ流す。返すのは記録の回の形（src/run-trial.mjs と同じ。driver は fuzz、goal は null）
async function segment(app, browser, n, o) {
  // 持ち越すデータ（o.data）があれば、それで開く。記録の回に残し、縮めるときも再生するときも同じデータで開く。
  // そのデータで開けなければ、初めのデータで開き直して続け、訳を carryError に残す（アプリの dump が、読み込めない形で
  // 書き出すことがある。Actual で、ファイルの取り込みの画面を行き来した区切りのあと、2026-12-15）
  let carried = o.data;
  let carryError = null;
  let opened;
  try {
    opened = await openFor(app, browser, null, carried ? { data: carried } : {});
  } catch (error) {
    if (!carried) {
      throw error;
    }
    carryError = firstLine(error);
    carried = null;
    opened = await openFor(app, browser, null, {});
  }
  const { context, page, watcher } = opened;
  const writes = countWrites(page, o.api);
  const pace = paceOf(o.kind, o);
  const checked = o.kind === "checked";
  const steps = [];
  const findings = [];
  const collect = (step, found) => findings.push(...found.map((f) => ({ step, ...f })));
  // 部品を選んだ回数は区切りをまたいで持つ。前の手で打った欄は、開き直したので忘れる
  o.memo.last = null;
  // 始めの画面は、速い区切りでも落ち着くのを待って読む（再生で、始めの画面を比べる）
  let screen = await screenForChoice(page, o.wait);
  const origin = originOf(page.url());
  const run = { app: o.info, driver: "fuzz", goal: null, run: n, result: "explored", ...(o.kind === "plain" ? {} : { [o.kind]: true }), start: screen.hash, startShape: shapeHash(screen.path, screen.tree), startTree: masked(screen.tree), ...(carried ? { startData: carried } : {}), ...(carryError ? { carryError } : {}), steps, findings };
  let data = checked ? await snapshotOf(app, page) : null;
  let lastChange = null;
  writes.take();
  collect(0, watcher.drain());
  const after = async (entry) => {
    screen = await pace.look(page);
    const w = writes.take();
    collect(entry.step, watcher.drain());
    steps.push({ ...entry, changed: screen.hash !== entry.before, screen: screen.hash, shape: shapeHash(screen.path, screen.tree), ...(w ? { writes: w } : {}), ...(screen.settled || o.kind === "fast" ? {} : { unsettled: true }) });
    delete steps.at(-1).before;
  };
  const begun = Date.now();
  try {
    for (let step = 1; step <= o.limit && Date.now() < o.deadline; step += 1) {
      const before = screen.hash;
      if (checked && o.random() < o.detourRate) {
        // 寄り道の random の手は、速い区切りと同じ選び方（src/explore.mjs の pickAction）。cancel の押す手は actionSpace から
        const space = actionSpace(screen, o.pool);
        const pick = await pickDetour(app, page, screen, space, lastChange, o.random, { memo: o.memo, pool: o.pool });
        const act = pick.choice ? actOf(pick.choice, screen.elements) : undefined;
        const d = await runDetour(page, app, screen, pick, data, lastChange);
        data = d.data;
        lastChange = d.lastChange;
        collect(step, d.findings);
        await after({ step, before, chosen: d.label, ...(act ? { act } : {}), detour: pick.kind, outcome: d.outcome });
        o.memo.last = null;
      } else {
        const choice = pickAction(o.random, screen, await pace.nav(page), o.pool, o.memo);
        if (!choice) {
          break;
        }
        const act = actOf(choice, screen.elements);
        const outcome = await pace.act(page, screen, choice);
        await after({ step, before, chosen: actionText(choice), act, outcome });
        if (checked) {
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
  run.seconds = (Date.now() - begun) / 1000;
  collect(steps.length, watcher.drain());
  // 次の区切りへ持ち越すデータ（記録の回には入れない）
  const endData = o.carry ? await app.dump(page).catch(() => null) : null;
  await context.close();
  return { run, endData };
}

// 手の並びを新しく開いて流し、sig の指摘が出たかを見る。pace は paceOf の速さ。
// 返すのは { ok, findings }。対象が見つからない手があれば、出なかったとみる
// data は区切りの始めのデータ（持ち越した区切りだけ）
async function reproduces(app, browser, steps, sig, pace, wait, data) {
  const { context, page, watcher } = await openFor(app, browser, null, data ? { data } : {});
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
        await pace.act(page, screen, choice);
      }
      screen = await pace.look(page);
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

// 人の速さで出なかった異常を、replay --late に掛ける。返すのは { forms: [出た形の名前], tried: 試した箇所の数, error }
async function timingOf(app, run, sig) {
  try {
    const [r] = await runTiming(app, { all: undefined }, [run], {});
    if (!r) {
      return { forms: [], tried: 0, error: t("explore.lateUnused") };
    }
    if (r.controlError) {
      return { forms: [], tried: 0, error: r.controlError };
    }
    const forms = Object.entries(r.forms).filter(([, f]) => f.findings.some((x) => signatureOf(x) === sig)).map(([form]) => form);
    return { forms, tried: Object.values(r.forms).reduce((n, f) => n + f.tried.length, 0) };
  } catch (error) {
    return { forms: [], tried: 0, error: firstLine(error) };
  }
}

// 縮めた異常の分け方の言葉
// fast は、見つけたのが速い区切りか。ふつうと確かめる区切りは、落ち着くのを待つ時間（--quiet）が人の速さより短い
function verdictText(v, fast) {
  if (v.humanPace) {
    return t("explore.v.human");
  }
  if (v.timing?.length) {
    return t("explore.v.timing", { forms: v.timing.map(formName).join(t("common.listSep")) });
  }
  return t(fast ? "explore.v.fast" : "explore.v.short", { note: v.timingNote });
}

// 異常の指摘ごとに、区切りの手を縮め、人の速さでも出るか、返事が遅れると出るかを見る。同じ見分けの指摘と、同じ区切りの
// 同じ手の指摘（元に戻すとやり直すの指摘は、1 つの確かめで一緒に出る）は、最初の 1 つだけ縮める。返すのは縮めた回の並びと言葉
async function shrinkBreaks(app, browser, runs, o) {
  const done = new Set();
  const shrunk = [];
  const lines = [];
  const human = paceOf("human", o);
  for (const run of runs) {
    let suffix = 0;
    const pace = paceOf(run.fast ? "fast" : "plain", o);
    for (const f of run.findings.filter(isBreak)) {
      const sig = signatureOf(f);
      const at = `${run.run}@${f.step}`;
      if (done.has(sig) || done.has(at)) {
        continue;
      }
      done.add(sig);
      done.add(at);
      const where = t("explore.where", { run: run.run, kind: segmentName(run.fast ? "fast" : "plain"), step: f.step });
      // 例外の呼び出しの並び（記録の stack）。見出しの行のすぐ下に出す
      const calls = f.stack ? [`    ${t("explore.calls")}: ${f.stack}`] : [];
      if (f.step === 0) {
        lines.push(`- ${sig}: ${where}${t("explore.onOpen")}`, ...calls);
        continue;
      }
      const prefix = run.steps.filter((step) => step.step <= f.step);
      const first = await reproduces(app, browser, prefix, sig, pace, o.wait, run.startData);
      if (!first.ok) {
        lines.push(`- ${sig}: ${where}${t("explore.once", { n: prefix.length })}`, ...calls);
        continue;
      }
      const { items, tries } = await shrink(prefix, async (list) => (await reproduces(app, browser, list, sig, pace, o.wait, run.startData)).ok, o.budget);
      const again = await reproduces(app, browser, items, sig, pace, o.wait, run.startData);
      const steps = items.map((step, i) => ({ ...step, step: i + 1 }));
      suffix += 1;
      const id = `${run.run}m${suffix > 1 ? suffix : ""}`;
      // 縮めた回は、人の速さで再生する記録（速い区切りの印は外す。replay --late にも渡せる）
      const { fast: _, checked: __, novel: ___, seconds: ____, ...rest } = run;
      const record = { ...rest, run: id, steps, findings: again.findings.map((x) => ({ step: steps.length, ...x })) };
      const verdict = { humanPace: (await reproduces(app, browser, items, sig, human, {}, run.startData)).ok };
      if (!verdict.humanPace) {
        if (steps.some((step) => step.detour)) {
          verdict.timingNote = t("explore.note.detour");
        } else {
          const late = await timingOf(app, record, sig);
          verdict.timing = late.forms;
          verdict.timingNote = late.error ? t("explore.note.lateError", { error: late.error }) : late.tried === 0 ? t("explore.note.noTraffic") : t("explore.note.lateNone");
        }
      }
      shrunk.push({ ...record, shrunk: { from: run.run, step: f.step, pace: run.fast ? "fast" : "plain", finding: sig, tries: tries + 3, ...verdict } });
      lines.push(`- ${sig}: ${where} → ${t("explore.shrunk", { n: items.length, tries: tries + 3, verdict: verdictText(verdict, run.fast), id })}`, ...calls);
      lines.push(...steps.map((step) => `    ${step.step}. ${step.chosen}`));
    }
  }
  return { shrunk, lines };
}

// 広く探す。args は src/args.mjs の parseArgs の形。out があれば記録を runs/fuzz-<時刻>.json に置く。返すのは
// { runs（区切りと縮めた回）, breaks }
export async function runExplore(app, args, { out } = {}) {
  const cap = (value) => (value === undefined ? Infinity : Number(value));
  const phases = [
    { ...PHASES[0], minutes: Number(args.minutes ?? 10), total: cap(args.steps) },
    { ...PHASES[1], minutes: Number(args["settled-minutes"] ?? 2), total: cap(args["settled-steps"]) },
  ];
  const sizes = { fast: Number(args["fast-segment"] ?? 200), plain: Number(args.segment ?? 40), checked: Number(args.segment ?? 40) };
  const seed = Number(args.seed ?? 1);
  const wait = { quiet: Number(args.quiet ?? 200), interval: 50, timeout: 4000 };
  const fastWait = Number(args["fast-wait"] ?? 50);
  const detourRate = Number(args["detour-rate"] ?? 0.2);
  const budget = Number(args.shrink ?? 20);
  // 速い区切りで、データを初めに戻さず次の区切りへ持ち越すか（アプリが dump を持つときだけ。--carry 0 で戻す）
  const carry = canCarry(app) && Number(args.carry ?? 1) !== 0;
  const pool = valuePool(app);
  const api = apiOriginsOf(app);
  const browser = await launchFor(app);
  const info = await appInfo(app);
  // 区切りごとに版を読み直す（src/app.mjs の versionWatch）
  const versionChanged = versionWatch(app, info.version);
  const runs = [];
  const seen = new Set();
  const shapes = new Set();
  const file = out ? join(out, `fuzz-${new Date().toISOString().replace(/[:.]/g, "-")}.json`) : null;
  const save = (list) => file && writeFileSync(file, JSON.stringify(list, null, 1));
  const begun = Date.now();
  let used = 0;
  let n = 0;
  let data = null;
  const memo = newMemo();
  let result;
  try {
    for (const phase of phases) {
      const deadline = Date.now() + phase.minutes * 60000;
      let inPhase = 0;
      for (let k = 0; Date.now() < deadline && inPhase < phase.total; k += 1) {
        n += 1;
        const kind = phase.kinds[k % phase.kinds.length];
        const keep = carry && kind === "fast";
        const out = await segment(app, browser, n, { info, api, pool, wait, fastWait, kind, detourRate, deadline, limit: Math.min(sizes[kind], phase.total - inPhase), random: randomOf(seed * 100000 + n), memo, carry: keep, data: keep ? data : null });
        const run = out.run;
        // 異常が出たか、道具の誤りで止まった区切りのあとは、データを初めに戻す（壊れたデータのまま、同じ例外がくり返し出るのを
        // 避ける。2026-12-13、開き直さずに 10 分流した回で、同じ例外が 553 回出た）
        data = keep && !run.error && !run.findings.some(isBreak) ? out.endData : null;
        // 始めのデータは、異常の出た区切り（縮めて流し直す）にだけ残す。履歴の表が積み重なり、field_plan では 1 分で 1 区切り
        // 76 KB になった。ほかの区切りには印だけ付ける（再生すると、作り物のデータで開くので、記録とずれうる）
        if (run.startData && !run.findings.some(isBreak)) {
          delete run.startData;
          run.carried = true;
        }
        used += run.steps.length;
        inPhase += run.steps.length;
        // 速い区切りは replay --late の道筋にしないので、新しい書き込みの印も付けない
        const novel = run.fast ? [] : markNovel(run.steps, seen);
        if (novel.length) {
          run.novel = novel;
        }
        run.steps.forEach((step) => shapes.add(step.shape));
        const change = await versionChanged();
        if (change) {
          run.versionChanged = change;
        }
        runs.push(run);
        save(runs);
        const breaks = run.findings.filter(isBreak).length;
        const written = run.steps.filter((step) => step.writes).length;
        console.log(t("explore.segmentLine", { n, kind: segmentName(kind), carried: Boolean(run.startData || run.carried), carryError: run.carryError, steps: run.steps.length, seconds: run.seconds.toFixed(0), written, novel: novel.length, breaks, error: run.error }));
        if (change) {
          console.log(t("app.versionChanged", change));
        }
        if (run.steps.length === 0 && (run.error || sizes[kind] === 0)) {
          break;
        }
      }
    }
    const seconds = (Date.now() - begun) / 1000;
    const rate = (list) => {
      const n = list.reduce((sum, r) => sum + r.steps.length, 0);
      const s = list.reduce((sum, r) => sum + r.seconds, 0);
      return t("explore.rate", { n, perSecond: s ? (n / s).toFixed(1) : "-" });
    };
    console.log(`\n${t("explore.total", { segments: runs.length, steps: used, seconds: Math.round(seconds), fast: rate(runs.filter((r) => r.fast)), other: rate(runs.filter((r) => !r.fast)), shapes: shapes.size })}`);
    console.log(t("explore.novel", { n: runs.filter((r) => r.novel).length }));
    console.log(`${breakTally(runs)}\n${breakReport(runs)}`);
    const changedNote = versionChangedNote(runs, (r) => t("explore.segmentName", { n: runs.indexOf(r) + 1 }));
    if (changedNote) {
      console.log(changedNote);
    }
    const { shrunk, lines } = budget > 0 ? await shrinkBreaks(app, browser, runs, { wait, fastWait, budget }) : { shrunk: [], lines: [] };
    if (lines.length) {
      console.log(`\n${t("explore.shrunkHead")}:\n${lines.join("\n")}`);
    }
    result = { runs: [...runs, ...shrunk], breaks: runs.flatMap((r) => r.findings.filter(isBreak)) };
  } finally {
    await browser.close();
    save(result?.runs ?? runs);
    if (file) {
      console.log(t("common.record", { file }));
    }
  }
  return result;
}
