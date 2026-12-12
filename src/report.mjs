// 流した結果をまとめる部品。1 回ごとの行、結果の分け方、動かし手（Jev、でたらめ）の並べ表。
// 結果 r の形: { driver, goal, run, result, steps: [{ outcome, changed, actions, asked }] }。result は reached、stuck、limit、
// blocked、failed、jev:種類 のどれか（trials/actual/trial.mjs の solve）。

export const UNSURE = 0.4;
const NAMES = { jev: "Jev", random: "でたらめ" };
const driverName = (driver) => NAMES[driver] ?? driver;
const isJevTrouble = (r) => r.result.startsWith("jev:");
const count = (r, pred) => r.steps.filter(pred).length;
const mistake = (s) => s.outcome !== "ok" && s.outcome !== "none" && s.outcome !== "false-done" && !String(s.outcome).startsWith("jev:");

// 1 回ごとの行
export function summaryLine(r) {
  const head = `${driverName(r.driver)} ${r.goal} run${r.run}`;
  if (isJevTrouble(r)) {
    return `${head}: Jev の都合で止まった（${r.result.slice(4)}）、${r.steps.length - 1} 手のあと。${r.steps.at(-1).error}`;
  }
  const sizes = r.steps.map((s) => s.actions);
  return [
    `${head}: ${r.result}、${r.steps.length} 手`,
    `手の候補 ${Math.min(...sizes)}〜${Math.max(...sizes)} 個`,
    `画面の変わらない手 ${count(r, (s) => s.changed === false)}`,
    `できなかった手 ${count(r, mistake)}`,
    ...(r.driver === "jev"
      ? [
          `合う対象なし ${count(r, (s) => s.outcome === "none")}`,
          `届く前の done ${count(r, (s) => s.outcome === "false-done")}`,
          `確率 ${UNSURE} 未満の問いを含む手 ${count(r, (s) => s.asked.some((a) => a.top[0] && a.top[0].p < UNSURE))}`,
        ]
      : []),
  ].join("、");
}

// 結果を、届いた・UI の迷い・アプリの失敗の申告・Jev の都合に分けて数える
export function tally(results) {
  const groups = { 届いた: [], "迷い（行き詰まり、上限、blocked）": [], "アプリの失敗の申告（failed）": [], "Jev の都合（迷いに数えない）": [] };
  for (const r of results) {
    const key = r.result === "reached" ? "届いた" : r.result === "failed" ? "アプリの失敗の申告（failed）" : isJevTrouble(r) ? "Jev の都合（迷いに数えない）" : "迷い（行き詰まり、上限、blocked）";
    groups[key].push(`${driverName(r.driver)}:${r.goal}#${r.run}${isJevTrouble(r) ? `(${r.result.slice(4)})` : ""}`);
  }
  return Object.entries(groups)
    .map(([name, list]) => `${name}: ${list.length}${list.length ? `（${list.join(" ")}）` : ""}`)
    .join("\n");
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
  const lines = ["| 目的 | 動かし手 | 届いた | 届いた回の手数 | 画面の変わらない手（1 回あたり） | 合う対象なし（1 回あたり） | Jev の都合 |", "|---|---|---|---|---|---|---|"];
  const notes = [];
  for (const goal of goals) {
    const rate = {};
    for (const driver of drivers) {
      const all = results.filter((r) => r.goal === goal && r.driver === driver);
      if (all.length === 0) continue;
      const counted = all.filter((r) => !isJevTrouble(r));
      const reached = counted.filter((r) => r.result === "reached");
      rate[driver] = counted.length ? reached.length / counted.length : null;
      lines.push(
        `| ${goal} | ${driverName(driver)} | ${reached.length}/${counted.length} | ${fixed(mean(reached.map((r) => r.steps.length)))} | ${fixed(mean(counted.map((r) => count(r, (s) => s.changed === false))))} | ${driver === "jev" ? fixed(mean(counted.map((r) => count(r, (s) => s.outcome === "none")))) : "—"} | ${all.length - counted.length || ""} |`
      );
    }
    if (rate.random === undefined || rate.random === null || rate.jev === undefined || rate.jev === null) {
      continue;
    }
    const pct = (value) => `${Math.round(value * 100)}%`;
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
