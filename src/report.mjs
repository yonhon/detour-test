// 流した結果をまとめる部品。1 回ごとの行、結果の分け方、動かし手（Jev、でたらめ）の並べ表。
// 結果 r の形: { driver, goal, run, result, steps: [{ outcome, changed, actions, asked, detour? }], findings? }。result は reached、stuck、limit、
// blocked、failed、jev:種類 のどれか（src/run-trial.mjs の solve）。

import { KINDS } from "./invariants.mjs";
import { t as msg } from "./i18n.mjs";

export const UNSURE = 0.4;
// 上位 2 つの確率の差がこれより小さい問いを「迷った手」とする。2026-12-15 の field_plan の scenario で、139 問のうち 20 問。
// 届かない回でも、どの部品とどの部品で迷ったかが、画面の紛らわしい所の手がかりになる（Actual の「Payee」の 0.38 と 0.28 など）
export const CLOSE = 0.1;
const closeCall = (a) => a.top.length > 1 && a.top[0].p - a.top[1].p < CLOSE;
// Jev に尋ねる動かし手（寄り道つきも、寄り道でない手は Jev が選ぶ）
const asksJev = (driver) => driver !== "random";
const isBreak = (f) => KINDS[f.kind] === "break";
const DRIVERS = ["jev", "random", "chaos"];
const driverName = (driver) => (DRIVERS.includes(driver) ? msg(`report.driver.${driver}`) : driver);
const isJevTrouble = (r) => r.result.startsWith("jev:");
// 数えない回: Jev の都合で止まった回と、道具の誤り（tool-error）で止まった回
const isExcluded = (r) => isJevTrouble(r) || r.result === "tool-error";
const count = (r, pred) => r.steps.filter(pred).length;
const mistake = (s) => s.outcome !== "ok" && s.outcome !== "none" && s.outcome !== "false-done" && !String(s.outcome).startsWith("jev:");

// 1 回ごとの行
export function summaryLine(r) {
  const head = `${driverName(r.driver)} ${r.goal} run${r.run}`;
  if (r.result === "tool-error") {
    return msg("report.line.toolError", { head, error: r.error });
  }
  if (isJevTrouble(r)) {
    return msg("report.line.jevTrouble", { head, why: r.result.slice(4), steps: r.steps.length - 1, error: r.steps.at(-1).error });
  }
  const sizes = r.steps.map((s) => s.actions);
  return [
    msg("report.line.head", { head, result: r.result, steps: r.steps.length }),
    msg("report.line.choices", { min: Math.min(...sizes), max: Math.max(...sizes) }),
    msg("report.line.unchanged", { n: count(r, (s) => s.changed === false) }),
    msg("report.line.mistakes", { n: count(r, mistake) }),
    ...(asksJev(r.driver)
      ? [
          msg("report.line.none", { n: count(r, (s) => s.outcome === "none") }),
          msg("report.line.falseDone", { n: count(r, (s) => s.outcome === "false-done") }),
          msg("report.line.unsure", { limit: UNSURE, n: count(r, (s) => s.asked.some((a) => a.top[0] && a.top[0].p < UNSURE)) }),
          msg("report.line.close", { limit: CLOSE, n: count(r, (s) => s.asked.some(closeCall)) }),
        ]
      : []),
    ...(r.driver === "chaos" ? [msg("report.line.detours", { n: count(r, (s) => s.detour) })] : []),
    ...(r.findings ? [msg("report.line.findings", { breaks: r.findings.filter(isBreak).length, notes: r.findings.filter((f) => !isBreak(f)).length })] : []),
  ].join(msg("common.listSep"));
}

// 結果を、届いた・UI の迷い・アプリの失敗の申告・Jev の都合に分けて数える
export function tally(results) {
  const groups = { reached: [], lost: [], failed: [], jev: [], tool: [] };
  for (const r of results) {
    const key =
      r.result === "reached"
        ? "reached"
        : r.result === "failed"
          ? "failed"
          : isJevTrouble(r)
            ? "jev"
            : r.result === "tool-error"
              ? "tool"
              : "lost";
    groups[key].push(`${driverName(r.driver)}:${r.goal}#${r.run}${isJevTrouble(r) ? `(${r.result.slice(4)})` : ""}`);
  }
  return Object.entries(groups)
    .map(([group, list]) => `${msg(`report.group.${group}`)}: ${list.length}${list.length ? msg("common.paren", { text: list.join(" ") }) : ""}`)
    .join("\n");
}

// lostness（Smith 1996）。道に迷った度合いを 0（迷いなし）〜 1 近くで表す。L = √((N/S − 1)² + (R/N − 1)²)
// S は訪れた画面の延べ数、N は訪れた異なる画面の数、R は目的に届くのに最低限要る画面の数。
// 画面は画面のハッシュ。最初の画面も 1 回訪れたと数え、手を打つたびにそのあとの画面を 1 回訪れたと数える（画面の変わらない手は、
// 同じ画面への再訪）。合う対象なし・届く前の done は、何も打っていないので数えない。式は原論文で確かめていない（docs の報告）
export function screensOf(r) {
  if (!r.start) {
    return null; // 画面のハッシュを残す前の記録
  }
  const visits = [r.start, ...r.steps.filter((s) => s.screen).map((s) => s.screen)];
  return { S: visits.length, N: new Set(visits).size };
}

export function lostness({ N, S, R }) {
  return Math.sqrt((N / S - 1) ** 2 + (R / N - 1) ** 2);
}

// 目的ごとの R。本当の最短の道は分からないので、届いた回のうち、訪れた異なる画面がいちばん少ない回の N で代える
// （見つかった最良の道。回数が少ないと R が大きめになり、lostness は小さめに出る）
export function shortestScreens(results, goal) {
  const ns = results.filter((r) => r.goal === goal && r.result === "reached").map(screensOf).filter(Boolean).map((s) => s.N);
  return ns.length ? Math.min(...ns) : null;
}

const mean = (values) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);
const fixed = (value) => (value === null ? "—" : value.toFixed(1));

// 目的ごとの、動かし手の並べ表。Jev の都合で止まった回は数に入れず、別に書く。
// 読み方: でたらめでも半分以上届く目的は易しい（Jev の迷いの数を、ほかの目的と同じ重みで比べない）。
// Jev のほうがよく届く目的は、画面の読み取りが効いている。どちらも届かない目的は、読めない所があるか、目的が難しい。
// Jev がでたらめより届かない目的は、名前や並びが Jev を誤った方へ引いている
export function compareTable(results) {
  const goals = [...new Set(results.map((r) => r.goal))];
  const drivers = [...new Set(results.map((r) => r.driver))];
  const lines = [
    msg("report.table.head"),
    "|---|---|---|---|---|---|---|---|",
  ];
  const notes = [];
  for (const goal of goals) {
    const R = shortestScreens(results, goal);
    const rate = {};
    for (const driver of drivers) {
      const all = results.filter((r) => r.goal === goal && r.driver === driver);
      if (all.length === 0) continue;
      const counted = all.filter((r) => !isExcluded(r));
      const reached = counted.filter((r) => r.result === "reached");
      rate[driver] = counted.length ? reached.length / counted.length : null;
      const lost = reached.map(screensOf).filter(Boolean).map((s) => lostness({ ...s, R }));
      lines.push(
        `| ${goal} | ${driverName(driver)} | ${reached.length}/${counted.length} | ${fixed(mean(reached.map((r) => r.steps.length)))} | ${lost.length ? `${mean(lost).toFixed(2)}${msg("common.paren", { text: msg("common.range", { from: Math.min(...lost).toFixed(2), to: Math.max(...lost).toFixed(2) }) })}` : "—"} | ${fixed(mean(counted.map((r) => count(r, (s) => s.changed === false))))} | ${asksJev(driver) ? fixed(mean(counted.map((r) => count(r, (s) => s.outcome === "none")))) : "—"} | ${all.length - counted.length || ""} |`
      );
    }
    const has = (driver) => rate[driver] !== undefined && rate[driver] !== null;
    const pct = (value) => `${Math.round(value * 100)}%`;
    // 寄り道つきが寄り道なしより届かない目的は、寄り道（読み直し、でたらめの手）のあとの画面から、目的へ戻る手がかりが乏しい
    if (has("jev") && has("chaos") && rate.chaos < rate.jev) {
      notes.push(msg("report.note.chaosWorse", { goal, jev: pct(rate.jev), chaos: pct(rate.chaos) }));
    }
    if (!has("random") || !has("jev")) {
      continue;
    }
    if (rate.random >= 0.5) {
      notes.push(msg("report.note.easy", { goal, random: pct(rate.random) }));
    } else if (rate.jev > rate.random) {
      notes.push(msg("report.note.jevBetter", { goal, random: pct(rate.random), jev: pct(rate.jev) }));
    } else if (rate.jev === 0) {
      notes.push(msg("report.note.neither", { goal }));
    } else {
      notes.push(msg("report.note.jevWorse", { goal, random: pct(rate.random), jev: pct(rate.jev) }));
    }
  }
  return [...lines, ...(notes.length ? ["", ...notes] : [])].join("\n");
}

// 迷った手の一覧。Jev に尋ねた回の、上位 2 つの差が CLOSE 未満の問いを、目的と回と手ごとに並べる。
// 候補の文（text）のない記録（2026-12-15 までの記録）は、対象を要素の番号で書く
export function closeCalls(results) {
  const lines = [];
  for (const r of results) {
    if (!asksJev(r.driver)) continue;
    for (const s of r.steps) {
      for (const a of s.asked ?? []) {
        if (!closeCall(a)) continue;
        const [first, second] = a.top.map((c) => `${c.text ?? c.key} ${c.p}`);
        lines.push(msg("report.close.line", { goal: r.goal, run: r.run, step: s.step, operation: a.question === "operation", first, second, choice: a.choice }));
      }
    }
  }
  const head = msg("report.close.head", { limit: CLOSE, n: lines.length });
  return lines.length ? `${head}\n${lines.join("\n")}` : head;
}

// アプリが知らせた失敗の一覧。Jev が failed と答えた回の、直前の手と、そのときの画面の知らせと文。
// failed は「アプリが、できなかった・保存できなかったと知らせたか、落ちた」に絞ってある（src/decide.mjs）。アプリが例外を受け止めて
// 窓に出す失敗は、例外・コンソール・5xx の見張りには出ないので、ここが手がかりになる（2026-12-15 の field_plan の #17 の窓）。
// Jev の申告なので、issue にする前に人が確かめる。failed の回がなければ null
export function failedReport(results) {
  const failedRuns = results.filter((r) => r.result === "failed" && asksJev(r.driver));
  if (failedRuns.length === 0) {
    return null;
  }
  const lines = [msg("report.failed.head", { n: failedRuns.length })];
  for (const r of failedRuns) {
    const last = r.steps.at(-1);
    const before = r.steps.filter((s) => s.act).at(-1);
    const screen = last?.state?.screen;
    const text = [...(screen?.statuses ?? []), screen?.text ?? ""].join(" ").replace(/\s+/g, " ").trim();
    lines.push(msg("report.failed.line", { goal: r.goal, run: r.run, step: last?.step ?? "?", before: before?.chosen ?? msg("common.none"), text: text.length > 200 ? `${text.slice(0, 200)}…` : text || msg("report.failed.unreadable") }));
  }
  return lines.join("\n");
}

// 途中の目印の表（src/milestones.mjs）。目的と動かし手ごとに、目印ごとの「1 度でも満たした回」と、同時に満たした数のいちばん
// 多い所の平均。数えない回（Jev の都合、道具の誤り）は入れない。目印を持つ回がなければ null
export function milestoneTable(results) {
  const marked = results.filter((r) => r.milestones && !isExcluded(r));
  if (marked.length === 0) {
    return null;
  }
  const lines = [msg("report.ms.title"), "", msg("report.ms.head"), "|---|---|---|---|"];
  const keys = [...new Set(marked.map((r) => `${r.goal}\t${r.driver}`))];
  for (const key of keys) {
    const [goal, driver] = key.split("\t");
    const runs = marked.filter((r) => r.goal === goal && r.driver === driver);
    const names = runs[0].milestones.passed.map((m) => m.name);
    const cells = names.map((name, i) => `${name} ${runs.filter((r) => r.milestones.passed[i]?.step !== null && r.milestones.passed[i]?.step !== undefined).length}/${runs.length}`);
    lines.push(`| ${goal} | ${driverName(driver)} | ${cells.join(msg("common.listSep"))} | ${fixed(mean(runs.map((r) => r.milestones.best)))} / ${runs[0].milestones.total} |`);
  }
  const errors = [...new Set(marked.flatMap((r) => r.milestones.passed.filter((m) => m.error).map((m) => `${r.goal} ${m.name}: ${m.error}`)))];
  if (errors.length) {
    lines.push("", msg("report.ms.errors"), ...errors.map((e) => `- ${e}`));
  }
  return lines.join("\n");
}

// 記録のあらまし（比べの表の頭）。版の並び（なければ null）、目的の数、1 つの目的と動かし手あたりの回数のいちばん少ない所と
// 多い所、見回しのあり・なし（true、false、まざる "mixed"、2026-12-16 より前の記録で分からない null）、版が途中で変わった回の数
export function recordSummary(runs) {
  const per = new Map();
  for (const r of runs) per.set(`${r.goal}\t${r.driver}`, (per.get(`${r.goal}\t${r.driver}`) ?? 0) + 1);
  const counts = [...per.values()];
  const looks = new Set(runs.map((r) => r.lookAround));
  return {
    versions: [...new Set(runs.map((r) => r.app?.version).filter((v) => v !== null && v !== undefined))],
    goals: new Set(runs.map((r) => r.goal)).size,
    fewest: counts.length ? Math.min(...counts) : 0,
    most: counts.length ? Math.max(...counts) : 0,
    lookAround: looks.size > 1 ? "mixed" : looks.has(true) ? true : looks.has(false) ? false : null,
    changed: runs.filter((r) => r.versionChanged).length,
  };
}

// 目的と動かし手ごとの、届いた回・数えた回・数えない回・届いた回の手数の平均（比べの表の 1 つ側。届いた回がなければ手数は null）
export function reachOf(runs) {
  const counted = runs.filter((r) => !isExcluded(r));
  const reached = counted.filter((r) => r.result === "reached");
  return { reached: reached.length, counted: counted.length, excluded: runs.length - counted.length, steps: mean(reached.map((r) => r.steps.length)) };
}

// 全部届いていた目的が、1 回も届かなくなったか。3 回ほどの回数では 1 回の違いはゆらぎなので、この場合だけ印を付ける
export const lostAll = (before, after) => before.counted > 0 && before.reached === before.counted && after.counted > 0 && after.reached === 0;

// 目印ごとの、1 度でも満たした回と、目印を持つ数えた回（比べの目印の表の 1 つ側）。{ 名前: { passed, runs } }
export function milestonesOf(runs) {
  const marked = runs.filter((r) => r.milestones && !isExcluded(r));
  const out = {};
  for (const r of marked) {
    for (const m of r.milestones.passed) {
      out[m.name] ??= { passed: 0, runs: 0 };
      out[m.name].runs += 1;
      if (m.step !== null && m.step !== undefined) out[m.name].passed += 1;
    }
  }
  return out;
}

// 2 つの記録を比べる（compare。README.ja.md の「記録を比べる」）。before は基準、after は新しい記録（どちらも回の並び）。
// names は表の頭に出す記録の名前。goals、drivers は絞り込み（並び。なければ全部）。両方にある目的と動かし手ごとに、届いた回と届いた回の手数を
// 「基準 → 新規」で並べ、目印ごとの満たした回も並べる。回数や見回しの違う記録どうしも比べ、違いは頭のあらましで見せる
export function compareRecords(before, after, { names = ["", ""], goals = null, drivers = null } = {}) {
  const pick = (list) => list.filter((r) => (!goals || goals.includes(r.goal)) && (!drivers || drivers.includes(r.driver)));
  const sides = [pick(before), pick(after)];
  const lines = sides.map((runs, i) => msg("compare.side", { after: i === 1, name: names[i], ...recordSummary(runs) }));
  // 比べるのは、両方の記録にある目的と動かし手だけ。片方にしかないものは、名前だけを挙げる（新しい記録は、直した所の目的だけを
  // 流したものが多い）
  const keysOf = (runs) => [...new Set(runs.map((r) => `${r.goal}\t${r.driver}`))];
  const [beforeKeys, afterKeys] = sides.map(keysOf);
  const keys = beforeKeys.filter((key) => afterKeys.includes(key));
  const label = (key) => {
    const [goal, driver] = key.split("\t");
    return `${goal}${msg("common.paren", { text: driverName(driver) })}`;
  };
  const only = [beforeKeys.filter((key) => !afterKeys.includes(key)), afterKeys.filter((key) => !beforeKeys.includes(key))];
  const onlyLines = only.flatMap((list, i) => (list.length ? [msg("compare.only", { after: i === 1, list: list.map(label).join(msg("common.listSep")) })] : []));
  if (keys.length === 0) {
    return [...lines, ...onlyLines, "", msg("compare.nothing")].join("\n");
  }
  const runsOf = (runs, key) => runs.filter((r) => `${r.goal}\t${r.driver}` === key);
  lines.push("", msg("compare.head"), "|---|---|---|---|---|");
  let lost = 0;
  for (const key of keys) {
    const [goal, driver] = key.split("\t");
    // 両方の記録にある目的と動かし手なので、どちらの側にも回がある
    const [b, a] = sides.map((runs) => reachOf(runsOf(runs, key)));
    const mark = lostAll(b, a);
    lost += mark ? 1 : 0;
    const excluded = b.excluded || a.excluded ? `${b.excluded} → ${a.excluded}` : "";
    lines.push(`| ${goal} | ${driverName(driver)} | ${b.reached}/${b.counted} → ${a.reached}/${a.counted}${mark ? ` ${msg("compare.lost")}` : ""} | ${fixed(b.steps)} → ${fixed(a.steps)} | ${excluded} |`);
  }
  const marked = keys.filter((key) => sides.some((runs) => runsOf(runs, key).some((r) => r.milestones)));
  if (marked.length) {
    lines.push("", msg("compare.msTitle"), "", msg("compare.msHead"), "|---|---|---|---|");
    for (const key of marked) {
      const [goal, driver] = key.split("\t");
      const [b, a] = sides.map((runs) => milestonesOf(runsOf(runs, key)));
      const cell = (m) => (m ? `${m.passed}/${m.runs}` : "—");
      for (const name of [...new Set([...Object.keys(b), ...Object.keys(a)])]) {
        lines.push(`| ${goal} | ${driverName(driver)} | ${name} | ${cell(b[name])} → ${cell(a[name])} |`);
      }
    }
  }
  if (onlyLines.length) {
    lines.push("", ...onlyLines);
  }
  lines.push("", msg("compare.foot", { lost }));
  return lines.join("\n");
}
