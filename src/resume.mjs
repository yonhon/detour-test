// 試し（scenario・chaos）の回の並びと、止まった試しの続き（--resume。README.ja.md の「止まった試しの続きを流す」）。
// 回の並びは、回の番号ごとに、目的の順、動かし手の順（src/run-trial.mjs はこの順に流す）。続きは、記録の回の options
// （流したときの引数）から同じ並びを作り、Jev の都合で止まった回（jev:種類）と、流していない回だけを流す。ほかの回は記録から残す

// 回の名前（動かし手、目的、回の番号）。記録の回にも、並びの回にも使う
export const runKey = (r) => `${r.driver}\t${r.goal}\t${r.run}`;

// 流す回の並び。options は { drivers, goals, runs, baselineRuns }（でたらめは baselineRuns 回、ほかは runs 回）
export function planOf({ drivers, goals, runs, baselineRuns }) {
  const runsOf = (driver) => (driver === "random" ? baselineRuns : runs);
  const plan = [];
  for (let run = 1; run <= Math.max(...drivers.map(runsOf)); run += 1) {
    for (const goal of goals) {
      for (const driver of drivers.filter((d) => run <= runsOf(d))) {
        plan.push({ driver, goal, run });
      }
    }
  }
  return plan;
}

// 記録から続きを作る。返すのは { options, lookAround, kept, todo }。kept は残す回（Jev の都合で止まった回のほか）、todo は流す回の並び。
// options のない記録（0.2.1 までの記録）なら null（流したときの引数が分からない）
export function resumePlan(records) {
  const first = records.find((r) => r.options);
  if (!first) {
    return null;
  }
  const kept = records.filter((r) => !String(r.result).startsWith("jev:"));
  const done = new Set(kept.map(runKey));
  return { options: first.options, lookAround: first.lookAround === true, kept, todo: planOf(first.options).filter((r) => !done.has(runKey(r))) };
}

// 続きの、src/run-trial.mjs に渡す引数（src/args.mjs の parseArgs の形。値は文字）。options と見回しのあり・なしから作る
export function resumeArgs(options, lookAround) {
  return {
    drivers: options.drivers.join(","),
    goals: options.goals.join(","),
    steps: String(options.steps),
    runs: String(options.runs),
    "baseline-runs": String(options.baselineRuns),
    seed: String(options.seed),
    "detour-rate": String(options.detourRate),
    ...(options.fault ? { fault: options.fault } : {}),
    latency: String(options.latency),
    [lookAround ? "look-around" : "no-look-around"]: undefined,
  };
}
