// 返事の時期の確かめの本体（部品は src/timing.mjs）。src/run-trial.mjs の記録（runs/*.json）の回の手を道筋として借り、
// アプリの返事がブラウザーに届く時期と順番を道具が決めて、人の速さや遅い回線で起きる競り合いを毎回起こす。Jev もでたらめも
// 呼ばない（キーは要らない）。コマンドは replay <記録.json> --late（detour.mjs。前の check-timing）。--late を付けない再生
// （src/run-replay.mjs）は記録どおりに起きるかを見るもので、こちらはわざと条件を変えて、新しい壊れを探す。README.md の
// 「返事の時期を確かめる」。
//   --forms       試す形（既定は全部）。late-response、reversed、double-action、navigate-away
//   --goals、--only（回の番号）、--drivers で、使う回を絞る。既定は届いた回だけ（--all で届かなかった回も）。寄り道つきの回は使わない。
//                 fuzz の回（src/run-explore.mjs）は、それまでの区切りに出ていない書き込みの手を含む区切りだけを、その手までに
//                 切って使う（--all で全部の区切りを、切らずに）
//   --each        同じ道筋（目的と手の並びが同じ）の回もそれぞれ流す。既定は最初の 1 回だけ
// 始めの画面の形が記録と違っても流す（比べるのは記録ではなく対照の 2 回。記録は道筋を借りるだけで、道筋が合わなければ
// 対照の回で対象が見つからない）。違ったことは結果に残す（Grocy はコンテナを作り直すと、値段と家事の担当者が変わる）
// 回ごとに、まず返事を止めずに 2 回流し（対照）、手ごとの問い合わせの数、データの行の数の変わり方、手のあとの画面の形を
// 控える。2 回で同じだったものだけを比べる（アプリのもともとの揺れを、時期のせいと取り違えないため）。そのうえで:
//   late-response  打つ手の前の、問い合わせた手から返事を止め、打ち終えてから渡す。入れた値が書き換わらないか
//   reversed       問い合わせが 2 つ以上ある打つ手で、返事を止め、新しいものから渡す。手のあとの画面が対照と同じか
//   double-action  データを書いた押す手で、返事を止め、待つ間にもう一度押す。データの変わり方が対照と同じか
//   navigate-away  データを書いた押す手で、返事を止め、待つ間に前の画面へ戻る。データの変わり方と、戻った画面が変わらないか
//   lagged         どの手の返事も、次の手を打ったあとに渡す（遅い回線で、人が返事を待たずに次の手を打つ形。速く押したときに
//                  出る壊れが、人の速さでも起きるかを見る。src/run-explore.mjs）。対照に出なかった例外・5xx などを指摘する
// double-action と navigate-away は、試す手ごとに新しく開き、試した手で止める。late-response と reversed は 1 回で通す。
// 対照に出なかった例外・5xx なども指摘に入れる。壊れ（KINDS の break）があれば、コマンドの終了コードを 1 にする。
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { perform } from "./act.mjs";
import { apiOriginsOf, appInfo, openFor, snapshotOf } from "./app.mjs";
import { launchFor } from "./browser.mjs";
import { KINDS, treeDiff } from "./invariants.mjs";
import { trimToNovel } from "./explore.mjs";
import { actOf, appMismatch, choiceOf, currentDrivers, hasActs, masked, shapeHash } from "./replay.mjs";
import { locate, readScreen, screenForChoice, settle } from "./screen.mjs";
import { FORMS, formName, changeOf, changeText, confirmWriteFinding, countRequests, deltaOf, inputChangeKind, installHold, newFindings, planProbes, repeatWriteFinding, stableKeys, writeFinding } from "./timing.mjs";
import { t } from "./i18n.mjs";

const firstLine = (error) => error.message.replace(/\x1b\[[0-9;]*m/g, "").split("\n")[0];
const statusesOf = async (page) => (await readScreen(page).catch(() => ({ statuses: [] }))).statuses;

// 記録の手（act のある手）を、新しい文脈で順に行う。hooks は手の番号 → その手の行い方（なければ perform）。
// 返事を止めている間に次の手の対象が見つからなければ、返事を渡して読み直す（止めると打てない手。blocked に残す）。
// until があれば、その手で止める。返すのは { steps: [{ op, outcome, xhr, delta, change, shape, tree, ... }], findings, ... }
async function walk(app, browser, run, { hooks = {}, until = Infinity, wait = {} } = {}) {
  const calm = (p) => settle(p, wait);
  // データを持ち越した区切り（src/run-explore.mjs）は、その区切りの始めのデータで開く
  const { context, page, watcher } = await openFor(app, browser, app.goals[run.goal], { data: run.startData });
  const api = apiOriginsOf(app);
  const hold = await installHold(page, api);
  const counter = countRequests(page, api);
  const acts = run.steps.filter((step) => step.act);
  const steps = [];
  const findings = [];
  const collect = (i, found) => findings.push(...found.map((f) => ({ step: i, ...f })));
  const out = { steps, findings };
  try {
    let screen = await calm(page);
    out.startDiffers = Boolean(run.startShape) && shapeHash(screen.path, screen.tree) !== run.startShape;
    const start = page.url();
    let data = await snapshotOf(app, page);
    for (let i = 0; i < acts.length && i <= until; i += 1) {
      collect(i, watcher.drain());
      screen = await screenForChoice(page, wait);
      let choice = choiceOf(acts[i].act, screen.elements);
      let blocked = false;
      if (!choice && hold.active) {
        await hold.release();
        blocked = true;
        await calm(page);
        screen = await screenForChoice(page, wait);
        choice = choiceOf(acts[i].act, screen.elements);
      }
      if (!choice) {
        const { role, name, ordinal } = acts[i].act;
        out.missing = { step: i, target: t("timing.run.nth", { role, name: JSON.stringify(name ?? ""), n: ordinal + 1 }) };
        break;
      }
      counter.reset();
      const hook = hooks[i];
      const done = hook ? await hook({ page, screen, choice, hold, watcher, start, calm }) : { outcome: await perform(page, screen, choice) };
      screen = await calm(page);
      const xhr = counter.get();
      collect(i, done.findings ?? []);
      collect(i, watcher.drain());
      // データは返事を止めていないときに読む（Grocy の写しはページから API を呼ぶ）
      const next = hold.active ? data : await snapshotOf(app, page);
      const { findings: _, ...rest } = done;
      steps.push({ op: choice.op, label: acts[i].chosen ?? acts[i].act.op, xhr, delta: hold.active ? null : deltaOf(data, next), change: hold.active ? null : changeOf(data, next), shape: shapeHash(screen.path, screen.tree), tree: masked(screen.tree), ...(blocked ? { blocked } : {}), ...rest });
      data = next;
      if (done.stop) {
        break;
      }
    }
  } catch (error) {
    out.error = firstLine(error);
  } finally {
    await hold.release().catch(() => {});
    collect(steps.length, watcher.drain());
    await context.close();
  }
  return out;
}

// late-response の、返事を止め始める手と、打つ手
const holdFrom = () => async ({ page, screen, choice, hold }) => {
  hold.start();
  return { outcome: await perform(page, screen, choice), held: "start" };
};

const lateAt = () => async ({ page, screen, choice, hold, watcher, calm }) => {
  if (hold.count() === 0) {
    await hold.release();
    return { outcome: await perform(page, screen, choice), late: t("timing.run.noRequest") };
  }
  const loc = await locate(screen.root, choice.target.element);
  // 読み込み中（aria-busy）か、書き換えられない欄なら、人に待つよう示している。返事を渡してから打つ
  const busy = loc
    ? await loc
        .evaluate((el) => Boolean(el.closest('[aria-busy="true"]')) || el.readOnly === true || el.getAttribute("aria-readonly") === "true", null, { timeout: 2000 })
        .catch(() => false)
    : false;
  if (busy) {
    await hold.release();
    return { outcome: await perform(page, screen, choice), late: t("timing.run.busy") };
  }
  let handle = null;
  let before = [];
  let released = [];
  const outcome = await perform(page, screen, choice, {
    typed: async (l) => {
      handle = await l.elementHandle({ timeout: 1000 }).catch(() => null);
      before = await statusesOf(page);
      released = await hold.release();
    },
  });
  const found = watcher.drain();
  if (found.some((f) => f.kind === "input-changed")) {
    await calm(page);
    const after = await statusesOf(page);
    const connected = handle ? await handle.evaluate((el) => el.isConnected).catch(() => false) : true;
    for (const f of found.filter((x) => x.kind === "input-changed")) {
      f.kind = inputChangeKind({ connected, before, after });
      f.detail = t("timing.run.released", { detail: f.detail, list: released.map((r) => `${r.method} ${new URL(r.url).pathname}`).join(t("common.listSep")), notices: f.kind === "input-changed-notified" ? after.filter((s) => !before.includes(s)).join(" / ") : null });
    }
  }
  return { outcome, late: t("timing.run.lateDone", { n: released.length }), findings: found };
};

const reversedAt = () => async ({ page, screen, choice, hold }) => {
  hold.start();
  let count = 0;
  const outcome = await perform(page, screen, choice, {
    typed: async () => {
      await hold.quiet(500, 3000);
      count = hold.count();
      await hold.release({ reverse: true, gap: 50 });
    },
  });
  return { outcome, reversed: count };
};

// もう一度押す。押せなければ（押せなくした、隠した、消えた）守られている
async function pressAgain(page, screen, choice) {
  try {
    if (choice.op === "enter") {
      await page.keyboard.press("Enter");
      return t("timing.run.pressed");
    }
    const loc = await locate(screen.root, choice.target.element);
    if (!loc) {
      return t("timing.run.gone");
    }
    if (choice.op === "submit") {
      await loc.press("Enter", { timeout: 1000 });
    } else {
      await loc.click({ timeout: 1000 });
    }
    return t("timing.run.pressed");
  } catch {
    return t("timing.run.blocked");
  }
}

const doubleAt = () => async ({ page, screen, choice, hold }) => {
  hold.start();
  const outcome = await perform(page, screen, choice);
  await page.waitForTimeout(300);
  if (hold.count() === 0) {
    await hold.release();
    return { outcome, second: t("timing.run.noWait"), stop: true };
  }
  const second = await pressAgain(page, screen, choice);
  await page.waitForTimeout(300);
  const released = await hold.release();
  return { outcome, second, released: released.length, stop: true };
};

// 返事を待ってから、もう一度押す（double-action の比べの相手）。押すたびに書く手（足すボタンなど）は、これでも 2 回分書く。
// 1 回目で画面が変わり、部品の順番がずれることがあるので、読み直して同じ部品を探す
const twiceAt = () => async ({ page, screen, choice, calm }) => {
  const act = actOf(choice, screen.elements);
  const outcome = await perform(page, screen, choice);
  await calm(page);
  const again = await screenForChoice(page);
  const next = choiceOf(act, again.elements);
  const second = next ? await pressAgain(page, again, next) : t("timing.run.gone");
  return { outcome, second, stop: true };
};

// 返事を 1 手遅らせる。この手の前に預かった返事（前の手の返事）を取り出し、この手を打って画面が落ち着いてから渡す
const laggedAt = () => async ({ page, screen, choice, hold, calm }) => {
  if (!hold.active) {
    hold.start();
  }
  const previous = hold.detach();
  const outcome = await perform(page, screen, choice);
  await calm(page);
  for (const entry of previous) {
    await entry.deliver();
  }
  return { outcome, lagged: previous.length };
};

const navigateAt = () => async ({ page, screen, choice, hold, start, calm }) => {
  hold.start();
  const outcome = await perform(page, screen, choice);
  await page.waitForTimeout(300);
  if (hold.count() === 0) {
    await hold.release();
    return { outcome, moved: t("timing.run.noWait"), stop: true };
  }
  hold.pause();
  const from = page.url();
  await page.goBack({ waitUntil: "load", timeout: 15000 }).catch(() => null);
  // 戻る先がない（最初の画面だった）と、ブラウザーの空のページか、アプリの外へ出る。そのときは最初の画面を開き直す
  if (page.url() === from || new URL(page.url()).origin !== new URL(start).origin) {
    await page.goto(start, { waitUntil: "load", timeout: 30000 }).catch(() => null);
  }
  const before = await calm(page);
  const released = await hold.release();
  const after = await calm(page);
  const findings = [];
  if (before.hash !== after.hash) {
    findings.push({ kind: "late-screen", detail: `${t("timing.run.lateScreen", { from: new URL(from).pathname, to: after.path })}\n${treeDiff(before.tree, after.tree)}` });
  }
  return { outcome, moved: `${new URL(from).pathname} → ${after.path}`, released: released.length, findings, stop: true };
};

const filterOf = (args, key) => (args[key] ? new Set(String(args[key]).split(",")) : null);

// 回の道筋の鍵。目的と、手ごとの操作・対象の役割・数字と ID を伏せた名前・同じ部品の中での順番・入れた値
// （記録の再生が対象を探すのと同じ見方。src/replay.mjs の findTarget）。鍵が同じ回は、同じ画面で同じ手を行う
export function routeKey(run) {
  const acts = run.steps.filter((step) => step.act).map(({ act }) => [act.op, act.role ?? "", masked(act.name ?? ""), act.ordinal ?? 0, act.value ?? null]);
  return JSON.stringify([run.goal, acts]);
}

// 使う回を選ぶ。同じ道筋の回は、最初の 1 回だけ使う（--each でそれぞれ流す。返事の時期の確かめは同じ道筋なら同じ結果に
// なる。2026-12-13、Grocy の同じ道筋の 3 回は、3 回とも同じだった）。返すのは { use: [回], skipped: [言葉] }
export function pickRuns(records, args, info) {
  const goals = filterOf(args, "goals");
  const runs = filterOf(args, "only");
  const drivers = filterOf(args, "drivers");
  const use = [];
  const skipped = [];
  const seen = new Map();
  for (const run of records) {
    const head = `${run.driver} ${run.goal ?? "-"} run${run.run}`;
    if ((goals && !goals.has(run.goal)) || (runs && !runs.has(String(run.run))) || (drivers && !drivers.has(run.driver))) continue;
    const mismatch = appMismatch(run, info);
    if (mismatch?.skip) skipped.push(`${head}: ${mismatch.skip}`);
    else if (run.driver === "chaos" || run.steps.some((step) => step.detour)) skipped.push(`${head}: ${t("timing.skip.chaos")}`);
    else if (!hasActs(run)) skipped.push(`${head}: ${t("timing.skip.noActs")}`);
    else if (run.fast) skipped.push(`${head}: ${t("timing.skip.fast")}`);
    else if (run.driver === "fuzz" && !("all" in args)) {
      const cut = run.novel ? trimToNovel(run) : null;
      if (!cut) skipped.push(`${head}: ${t("timing.skip.noNovel")}`);
      else if (seen.has(routeKey(cut))) skipped.push(`${head}: ${t("timing.skip.same", { other: seen.get(routeKey(cut)) })}`);
      else {
        seen.set(routeKey(cut), head);
        use.push(cut);
      }
    } else if (run.result !== "reached" && !("all" in args)) skipped.push(`${head}: ${t("timing.skip.notReached")}`);
    else if (seen.has(routeKey(run)) && !("each" in args)) skipped.push(`${head}: ${t("timing.skip.sameEach", { other: seen.get(routeKey(run)) })}`);
    else {
      seen.set(routeKey(run), head);
      use.push(run);
    }
  }
  return { use, skipped };
}

// 1 回ぶんを確かめる。返すのは { run, forms: { 形: { tried, notes, findings } }, controlError }
async function checkRun(app, args, browser, run, forms, wait) {
  const a = await walk(app, browser, run, { wait });
  // 始めの画面が記録と違っても、対照は 2 回流す（1 回だけだと、回ごとに変わる画面の部分やデータの欄を見分けられない）
  const b = a.error || a.missing ? a : await walk(app, browser, run, { wait });
  for (const c of [a, b]) {
    if (c.error) return { controlError: t("timing.run.controlError", { error: c.error }) };
    if (c.missing) return { controlError: t("timing.run.controlMissing", { step: c.missing.step + 1, target: c.missing.target }) };
  }
  const plan = planProbes(a.steps, b.steps);
  const controls = [a, b];
  const result = { ...(a.startDiffers ? { startDiffers: true } : {}), plan: { late: plan.late, reversed: plan.reversed, writes: plan.writes, lagged: plan.lagged, stableShape: plan.stableShape.length, steps: a.steps.length }, forms: {} };
  const label = (i) => t("timing.run.label", { step: i + 1, label: a.steps[i].label });
  const fresh = (found) => newFindings(found, controls);
  // 行の数は同じで、変わった行の数か中身だけが違う指摘を確かめ直す。同じ形をもう 1 回と、対照をもう 1 回流す。
  // 試した回の違いがくり返し、対照が揺れなければ壊れ。どちらかが外れれば、アプリが回ごとに違う中身を書く（乱数など）として記録だけ
  const confirmWrite = async (f, i) => {
    const hook = f.kind === "double-action" ? doubleAt() : navigateAt();
    const again = (await walk(app, browser, run, { hooks: { [i]: hook }, until: i, wait })).steps[i];
    const third = (await walk(app, browser, run, { until: i, wait })).steps[i];
    return confirmWriteFinding(f, a.steps[i], again, third, label(i), stableKeys(a.steps[i].change, b.steps[i].change));
  };

  if (forms.has("late-response")) {
    const hooks = {};
    for (const w of plan.late) {
      hooks[w.from] = holdFrom();
      hooks[w.to] = lateAt();
    }
    const p = plan.late.length ? await walk(app, browser, run, { hooks, wait }) : null;
    result.forms["late-response"] = {
      tried: plan.late.map((w) => `${t("timing.run.span", { from: label(w.from), to: label(w.to) })}: ${p?.steps[w.to]?.late ?? (p?.error ? t("timing.run.stopped", { error: p.error }) : t("timing.run.notReached"))}${p?.steps.slice(w.from + 1, w.to + 1).some((s) => s.blocked) ? t("timing.run.blockedEarly") : ""}`),
      findings: p ? fresh(p.findings) : [],
    };
  }
  if (forms.has("reversed")) {
    const hooks = Object.fromEntries(plan.reversed.map((i) => [i, reversedAt()]));
    const p = plan.reversed.length ? await walk(app, browser, run, { hooks, wait }) : null;
    const findings = p ? fresh(p.findings) : [];
    const tried = [];
    for (const i of plan.reversed) {
      const s = p?.steps[i];
      if (!s) {
        tried.push(`${label(i)}: ${t("timing.run.notReached")}`);
        continue;
      }
      tried.push(`${label(i)}: ${t("timing.run.reversed", { n: s.reversed })}`);
      if (s.reversed >= 2 && plan.stableShape.includes(i) && s.shape !== a.steps[i].shape) {
        findings.push({ step: i, kind: "stale-response", detail: `${t("timing.run.stale", { label: label(i) })}\n${treeDiff(a.steps[i].tree, s.tree)}` });
      }
    }
    result.forms.reversed = { tried, findings };
  }
  for (const form of ["double-action", "navigate-away"]) {
    if (!forms.has(form)) continue;
    const tried = [];
    const findings = [];
    for (const i of plan.writes) {
      const p = await walk(app, browser, run, { hooks: { [i]: form === "double-action" ? doubleAt() : navigateAt() }, until: i, wait });
      const s = p.steps[i];
      if (!s) {
        tried.push(`${label(i)}: ${t("timing.run.notReached")}${p.error ? t("common.paren", { text: p.error }) : ""}`);
        continue;
      }
      const what = form === "double-action" ? s.second : s.moved;
      tried.push(`${label(i)}: ${t("timing.run.data", { what, change: changeText(s.change), control: changeText(a.steps[i].change) })}`);
      findings.push(...fresh(p.findings));
      if (what !== t("timing.run.noWait")) {
        const stable = stableKeys(a.steps[i].change, b.steps[i].change);
        let f = writeFinding(form, a.steps[i], s, label(i), stable);
        // 1 回より多く書いたときは、返事を待って 2 回押したときと比べる。同じなら、押すたびに書く手（記録だけ）。
        // 2026-12-13、field_plan の畝を足すボタンが、待つ間に 2 回押すと 2 本足すのを壊れとみていた
        if (form === "double-action" && f && KINDS[f.kind] === "break") {
          const twice = (await walk(app, browser, run, { hooks: { [i]: twiceAt() }, until: i, wait })).steps[i];
          f = repeatWriteFinding(f, twice, s, label(i), stable);
        }
        if (f?.soft && KINDS[f.kind] === "break") {
          findings.push({ step: i, ...(await confirmWrite(f, i)) });
        } else if (f) {
          findings.push({ step: i, kind: f.kind, detail: f.detail });
        }
      }
    }
    result.forms[form] = { tried, findings };
  }
  if (forms.has("lagged")) {
    // 全部の手で、前の手の返事をこの手のあとに渡す（最初の手から止め始める）
    const hooks = Object.fromEntries(a.steps.map((_, i) => [i, laggedAt()]));
    const p = plan.lagged.length ? await walk(app, browser, run, { hooks, wait }) : null;
    result.forms.lagged = {
      tried: plan.lagged.map((i) => `${label(i)}: ${p?.steps[i + 1] ? t("timing.run.lagged", { label: a.steps[i + 1].label }) : p?.error ? t("timing.run.stopped", { error: p.error }) : t("timing.run.notReached")}`),
      findings: p ? fresh(p.findings) : [],
    };
  }
  return result;
}

const isBreak = (f) => KINDS[f.kind] === "break";

// 結果の言葉
export function timingReport(results) {
  const lines = [];
  for (const r of results) {
    const head = `${r.run.driver} ${r.run.goal ?? "-"} run${r.run.run}`;
    if (r.controlError) {
      lines.push(`${head}: ${r.controlError}`);
      continue;
    }
    lines.push(`${head}${t("timing.rep.head", { steps: r.plan.steps, stable: r.plan.stableShape, startDiffers: r.startDiffers })}`);
    for (const [form, f] of Object.entries(r.forms)) {
      const kinds = f.findings.map((x) => `${x.kind}${isBreak(x) ? t("timing.rep.break") : ""}`);
      lines.push(`  ${formName(form)}: ${t("timing.rep.form", { tried: f.tried.length, kinds: kinds.join(t("common.listSep")) })}`);
      for (const tried of f.tried) lines.push(`    - ${tried}`);
      for (const x of f.findings) {
        const [first, ...rest] = x.detail.split("\n");
        lines.push(`    ! ${t("timing.rep.finding", { step: x.step + 1, kind: x.kind })}: ${first}`);
        lines.push(...rest.map((line) => `        ${line}`));
      }
    }
  }
  const all = results.flatMap((r) => Object.values(r.forms ?? {}).flatMap((f) => f.findings));
  const breaks = all.filter(isBreak);
  lines.push("", t("timing.rep.total", { breaks: breaks.length, kinds: [...new Set(breaks.map((f) => f.kind))].join(t("common.listSep")), notes: all.length - breaks.length }));
  return lines.join("\n");
}

// records の回で確かめる。out があれば、結果を runs/timing-<時刻>.json に残す。quiet は、画面が落ち着いたとみるまでの
// ミリ秒（src/screen.mjs の settle。既定 750）。すぐに返事を返す作り物のアプリのテストだけが短くする。返すのは回ごとの結果
export async function runTiming(app, args, records, { out, quiet } = {}) {
  const wait = quiet === undefined ? {} : { quiet };
  const forms = new Set(args.forms ? String(args.forms).split(",") : FORMS);
  const unknown = [...forms].filter((f) => !FORMS.includes(f));
  if (unknown.length) {
    throw new Error(t("timing.rep.unknownForm", { unknown: unknown.join(", "), forms: FORMS.join(", ") }));
  }
  const browser = await launchFor(app);
  const info = await appInfo(app);
  const { use, skipped } = pickRuns(records, args, info);
  for (const line of skipped) console.log(t("timing.rep.skip", { line }));
  const results = [];
  const begun = Date.now();
  try {
    for (const run of use) {
      const r = await checkRun(app, args, browser, run, forms, wait);
      results.push({ run: { driver: run.driver, goal: run.goal, run: run.run }, ...r });
      console.log(timingReport([results.at(-1)]).split("\n\n")[0]);
    }
  } finally {
    await browser.close();
  }
  const report = timingReport(results);
  console.log(`\n${report.split("\n").at(-1)}${t("timing.rep.time", { runs: results.length, seconds: Math.round((Date.now() - begun) / 1000) })}`);
  if (out) {
    const file = join(out, `timing-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
    writeFileSync(file, JSON.stringify({ app: info, forms: [...forms], results }, null, 2));
    console.log(`${t("common.record")}: ${file}`);
  }
  return results;
}

export const timingBreaks = (results) => results.flatMap((r) => Object.values(r.forms ?? {}).flatMap((f) => f.findings)).filter(isBreak);

export const readRecords = (file) => currentDrivers(JSON.parse(readFileSync(file, "utf8")));
