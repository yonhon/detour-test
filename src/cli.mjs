// コマンドの形（detour.mjs、README.md の「動かし方」）。最初の語で、することを選ぶ:
//   verify fit | goals | faults   道具がアプリに合っているか、目的の判定、壊れの確かめの感度を確かめる（Jev は呼ばない）
//   scenario                      目的に向かって、まっすぐ進む（Jev と、比べる相手のでたらめ）。迷いの数を見る
//   chaos                         目的に向かう途中に、寄り道（乱れ）を混ぜる（寄り道つきの Jev）。壊れないかを見る
//   fuzz                          目的なしに、でたらめに動かし、壊れを広く探す（Jev は呼ばない）
//   replay <記録.json> [--late]    記録を再生する。--late は、返事の時期を変えて流す（返事の時期の確かめ）
// route は、コマンドの行を、本体（src/run-*.mjs）の名前と引数に直す。

export const COMMANDS = ["verify", "scenario", "chaos", "fuzz", "replay"];
export const VERIFY = { fit: "survey", goals: "check-goals", faults: "check-faults" };

// コマンドごとに受け付ける引数（--app は全部）
const KNOWN = {
  survey: ["runs", "steps", "seed", "checks"],
  "check-goals": ["goals"],
  "check-faults": ["faults"],
  scenario: ["drivers", "goals", "steps", "runs", "baseline-runs", "seed", "latency", "look-around", "no-look-around"],
  chaos: ["goals", "steps", "runs", "seed", "detour-rate", "fault", "latency", "look-around", "no-look-around"],
  fuzz: ["minutes", "steps", "settled-minutes", "settled-steps", "segment", "fast-segment", "fast-wait", "seed", "quiet", "detour-rate", "shrink", "carry"],
  replay: ["goals", "only", "drivers", "fault", "latency", "force"],
  timing: ["goals", "only", "drivers", "forms", "all", "each"],
};

// argv（node detour.mjs のあと）を、本体の名前（run）と引数に直す。返すのは { run, args, file }。
// run は survey、check-goals、check-faults、scenario、chaos、fuzz、replay、timing
export function route(argv, parse) {
  const [command, ...words] = argv;
  let rest = words;
  let sub = null;
  if (command === "verify") {
    sub = rest[0];
    if (!Object.hasOwn(VERIFY, sub ?? "")) {
      throw new Error(`verify のあとに、確かめるものを選んでください: ${Object.keys(VERIFY).join("、")}（node detour.mjs verify fit --app actual）`);
    }
    rest = rest.slice(1);
  }
  const file = rest.find((a) => !a.startsWith("--") && a.endsWith(".json")) ?? null;
  let args = parse(rest.filter((a) => a !== file));
  if (!COMMANDS.includes(command)) {
    throw new Error(`することを選んでください: ${COMMANDS.join("、")}（node detour.mjs scenario --app actual）`);
  }
  let run = command === "verify" ? VERIFY[sub] : command;
  if (run === "replay" && "late" in args) {
    const { late: _, ...restArgs } = args;
    args = restArgs;
    run = "timing";
  }
  const unknown = Object.keys(args).filter((key) => key !== "app" && !KNOWN[run].includes(key));
  if (unknown.length) {
    const name = command === "verify" ? `verify ${sub}` : run === "timing" ? "replay --late" : command;
    throw new Error(`${name} では使わない引数です: ${unknown.map((k) => `--${k}`).join("、")}（使えるのは ${KNOWN[run].map((k) => `--${k}`).join("、")}）`);
  }
  // scenario と chaos は、試しの本体（src/run-trial.mjs）の動かし手を決めて流す
  if (run === "scenario") {
    // 既定は Jev だけ。でたらめは、Actual・Grocy・field_plan の 58 回で 1 回しか届かず、易しい目的や、Jev がでたらめより届かない
    // 目的を見分ける役目に出番がなかった（2026-12-16）。比べたいときは --drivers jev,random
    const drivers = String(args.drivers ?? "jev").split(",");
    const bad = drivers.filter((d) => d !== "jev" && d !== "random");
    if (bad.length) {
      throw new Error(`scenario の --drivers は jev か random です: ${bad.join("、")}（寄り道つきは chaos）`);
    }
    args = { ...args, drivers: drivers.join(",") };
  } else if (run === "chaos") {
    args = { ...args, drivers: "chaos" };
  }
  if ((run === "replay" || run === "timing") && !file) {
    throw new Error(`${run === "replay" ? "再生する" : "道筋に使う"}記録（runs/*.json）を渡してください`);
  }
  return { run, args, file };
}
