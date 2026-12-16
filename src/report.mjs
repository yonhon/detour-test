// 流した結果をまとめる部品。1 回ごとの行、結果の分け方、動かし手（Jev、でたらめ）の並べ表。
// 結果 r の形: { driver, goal, run, result, steps: [{ outcome, changed, actions, asked, detour? }], findings? }。result は reached、stuck、limit、
// blocked、failed、jev:種類 のどれか（src/run-trial.mjs の solve）。

import { KINDS } from "./invariants.mjs";

export const UNSURE = 0.4;
// 上位 2 つの確率の差がこれより小さい問いを「迷った手」とする。2026-12-15 の field_plan の scenario で、139 問のうち 20 問。
// 届かない回でも、どの部品とどの部品で迷ったかが、画面の紛らわしい所の手がかりになる（Actual の「Payee」の 0.38 と 0.28 など）
export const CLOSE = 0.1;
const closeCall = (a) => a.top.length > 1 && a.top[0].p - a.top[1].p < CLOSE;
const NAMES = { jev: "Jev", random: "でたらめ", chaos: "寄り道つき Jev" };
// Jev に尋ねる動かし手（寄り道つきも、寄り道でない手は Jev が選ぶ）
const asksJev = (driver) => driver !== "random";
const isBreak = (f) => KINDS[f.kind] === "break";
const driverName = (driver) => NAMES[driver] ?? driver;
const isJevTrouble = (r) => r.result.startsWith("jev:");
// 数えない回: Jev の都合で止まった回と、道具の誤り（tool-error）で止まった回
const isExcluded = (r) => isJevTrouble(r) || r.result === "tool-error";
const count = (r, pred) => r.steps.filter(pred).length;
const mistake = (s) => s.outcome !== "ok" && s.outcome !== "none" && s.outcome !== "false-done" && !String(s.outcome).startsWith("jev:");

// 1 回ごとの行
export function summaryLine(r) {
  const head = `${driverName(r.driver)} ${r.goal} run${r.run}`;
  if (r.result === "tool-error") {
    return `${head}: 道具の誤りで止まった。${r.error}`;
  }
  if (isJevTrouble(r)) {
    return `${head}: Jev の都合で止まった（${r.result.slice(4)}）、${r.steps.length - 1} 手のあと。${r.steps.at(-1).error}`;
  }
  const sizes = r.steps.map((s) => s.actions);
  return [
    `${head}: ${r.result}、${r.steps.length} 手`,
    `手の候補 ${Math.min(...sizes)}〜${Math.max(...sizes)} 個`,
    `画面の変わらない手 ${count(r, (s) => s.changed === false)}`,
    `できなかった手 ${count(r, mistake)}`,
    ...(asksJev(r.driver)
      ? [
          `合う対象なし ${count(r, (s) => s.outcome === "none")}`,
          `届く前の done ${count(r, (s) => s.outcome === "false-done")}`,
          `確率 ${UNSURE} 未満の問いを含む手 ${count(r, (s) => s.asked.some((a) => a.top[0] && a.top[0].p < UNSURE))}`,
          `迷った手（上位 2 つの差 ${CLOSE} 未満） ${count(r, (s) => s.asked.some(closeCall))}`,
        ]
      : []),
    ...(r.driver === "chaos" ? [`寄り道 ${count(r, (s) => s.detour)}`] : []),
    ...(r.findings ? [`壊れ ${r.findings.filter(isBreak).length}、記録だけ ${r.findings.filter((f) => !isBreak(f)).length}`] : []),
  ].join("、");
}

// 結果を、届いた・UI の迷い・アプリの失敗の申告・Jev の都合に分けて数える
export function tally(results) {
  const groups = { 届いた: [], "迷い（行き詰まり、上限、blocked）": [], "アプリの失敗の申告（failed）": [], "Jev の都合（迷いに数えない）": [], "道具の誤り（数えない）": [] };
  for (const r of results) {
    const key =
      r.result === "reached"
        ? "届いた"
        : r.result === "failed"
          ? "アプリの失敗の申告（failed）"
          : isJevTrouble(r)
            ? "Jev の都合（迷いに数えない）"
            : r.result === "tool-error"
              ? "道具の誤り（数えない）"
              : "迷い（行き詰まり、上限、blocked）";
    groups[key].push(`${driverName(r.driver)}:${r.goal}#${r.run}${isJevTrouble(r) ? `(${r.result.slice(4)})` : ""}`);
  }
  return Object.entries(groups)
    .map(([name, list]) => `${name}: ${list.length}${list.length ? `（${list.join(" ")}）` : ""}`)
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
    "| 目的 | 動かし手 | 届いた | 届いた回の手数 | lostness（届いた回） | 画面の変わらない手（1 回あたり） | 合う対象なし（1 回あたり） | 数えない回 |",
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
        `| ${goal} | ${driverName(driver)} | ${reached.length}/${counted.length} | ${fixed(mean(reached.map((r) => r.steps.length)))} | ${lost.length ? `${mean(lost).toFixed(2)}（${Math.min(...lost).toFixed(2)}〜${Math.max(...lost).toFixed(2)}）` : "—"} | ${fixed(mean(counted.map((r) => count(r, (s) => s.changed === false))))} | ${asksJev(driver) ? fixed(mean(counted.map((r) => count(r, (s) => s.outcome === "none")))) : "—"} | ${all.length - counted.length || ""} |`
      );
    }
    const has = (driver) => rate[driver] !== undefined && rate[driver] !== null;
    const pct = (value) => `${Math.round(value * 100)}%`;
    // 寄り道つきが寄り道なしより届かない目的は、寄り道（読み直し、でたらめの手）のあとの画面から、目的へ戻る手がかりが乏しい
    if (has("jev") && has("chaos") && rate.chaos < rate.jev) {
      notes.push(`${goal}: 寄り道つきのほうが届かない（Jev ${pct(rate.jev)}、寄り道つき ${pct(rate.chaos)}）。寄り道のあと戻れない所がある`);
    }
    if (!has("random") || !has("jev")) {
      continue;
    }
    if (rate.random >= 0.5) {
      notes.push(`${goal}: でたらめでも半分以上届く（${pct(rate.random)}）。易しい目的`);
    } else if (rate.jev > rate.random) {
      notes.push(`${goal}: Jev のほうがよく届く（でたらめ ${pct(rate.random)}、Jev ${pct(rate.jev)}）。画面の読み取りが効いている`);
    } else if (rate.jev === 0) {
      notes.push(`${goal}: どちらも届かない。読めない所があるか、目的が難しい`);
    } else {
      notes.push(`${goal}: Jev がでたらめより届かない（でたらめ ${pct(rate.random)}、Jev ${pct(rate.jev)}）。Jev を誤った方へ引く所がある`);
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
        const [first, second] = a.top.map((t) => `${t.text ?? t.key} ${t.p}`);
        lines.push(`- ${r.goal}#${r.run} 手 ${s.step} ${a.question === "operation" ? "操作" : "対象"}: ${first} / ${second}（選んだのは ${a.choice}）`);
      }
    }
  }
  return lines.length ? `迷った手（上位 2 つの差 ${CLOSE} 未満）: ${lines.length}\n${lines.join("\n")}` : `迷った手（上位 2 つの差 ${CLOSE} 未満）: 0`;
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
  const lines = [`アプリが知らせた失敗（Jev が failed と答えた回。人が確かめてから issue にする）: ${failedRuns.length}`];
  for (const r of failedRuns) {
    const last = r.steps.at(-1);
    const before = r.steps.filter((s) => s.act).at(-1);
    const screen = last?.state?.screen;
    const text = [...(screen?.statuses ?? []), screen?.text ?? ""].join(" ").replace(/\s+/g, " ").trim();
    lines.push(`- ${r.goal}#${r.run} ${last?.step ?? "?"} 手目: 直前の手 ${before?.chosen ?? "なし"}。画面: ${text.length > 200 ? `${text.slice(0, 200)}…` : text || "（読めない）"}`);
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
  const lines = ["途中の目印（1 度でも満たした回 / 回数。同時に満たした数は、回ごとのいちばん多い所の平均）", "", "| 目的 | 動かし手 | 目印 | 同時に満たした数 |", "|---|---|---|---|"];
  const keys = [...new Set(marked.map((r) => `${r.goal}\t${r.driver}`))];
  for (const key of keys) {
    const [goal, driver] = key.split("\t");
    const runs = marked.filter((r) => r.goal === goal && r.driver === driver);
    const names = runs[0].milestones.passed.map((m) => m.name);
    const cells = names.map((name, i) => `${name} ${runs.filter((r) => r.milestones.passed[i]?.step !== null && r.milestones.passed[i]?.step !== undefined).length}/${runs.length}`);
    lines.push(`| ${goal} | ${driverName(driver)} | ${cells.join("、")} | ${fixed(mean(runs.map((r) => r.milestones.best)))} / ${runs[0].milestones.total} |`);
  }
  const errors = [...new Set(marked.flatMap((r) => r.milestones.passed.filter((m) => m.error).map((m) => `${r.goal} ${m.name}: ${m.error}`)))];
  if (errors.length) {
    lines.push("", "目印の判定が動かなかった所（満たしていないと数えた）:", ...errors.map((e) => `- ${e}`));
  }
  return lines.join("\n");
}
