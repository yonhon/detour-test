// コマンドの形（detour.mjs、README.md の「動かし方」）。最初の語で、することを選ぶ:
//   verify fit | goals | faults   道具がアプリに合っているか、目的の判定、壊れの確かめの感度を確かめる（Jev は呼ばない）
//   scenario                      目的に向かって、まっすぐ進む（Jev と、比べる相手のでたらめ）。迷いの数を見る
//   chaos                         目的に向かう途中に、寄り道（乱れ）を混ぜる（寄り道つきの Jev）。壊れないかを見る
//   fuzz                          目的なしに、でたらめに動かし、壊れを広く探す（Jev は呼ばない）
//   replay <記録.json> [--late]    記録を再生する。--late は、返事の時期を変えて流す（返事の時期の確かめ）
// 前の書き方（trial、explore、survey、check-goals、check-faults、check-timing と、前の引数の名前）も受け付け、新しい
// 書き方を 1 行知らせる（notice）。route は、コマンドの行を、本体（src/run-*.mjs）の名前と引数に直す。

export const COMMANDS = ["verify", "scenario", "chaos", "fuzz", "replay"];
export const VERIFY = { fit: "survey", goals: "check-goals", faults: "check-faults" };

// コマンドごとに受け付ける引数（--app は全部）
const KNOWN = {
  survey: ["runs", "steps", "seed", "checks"],
  "check-goals": ["goals"],
  "check-faults": ["faults"],
  scenario: ["drivers", "goals", "steps", "runs", "baseline-runs", "seed", "latency"],
  chaos: ["goals", "steps", "runs", "seed", "detour-rate", "fault", "latency"],
  fuzz: ["minutes", "steps", "settled-minutes", "settled-steps", "segment", "fast-segment", "fast-wait", "seed", "quiet", "detour-rate", "shrink", "carry"],
  replay: ["goals", "only", "drivers", "fault", "latency", "force"],
  timing: ["goals", "only", "drivers", "forms", "all", "each"],
  trial: ["drivers", "goals", "steps", "runs", "baseline-runs", "seed", "detour-rate", "fault", "latency"],
};

// 前の引数の名前 → 新しい名前（前のコマンドのときだけ直す）
const RENAMED = {
  trial: { "random-runs": "baseline-runs", detour: "detour-rate", driver: "drivers" },
  explore: { "normal-minutes": "settled-minutes", "normal-steps": "settled-steps", detour: "detour-rate" },
  replay: { runs: "only" }, // replay は新しい書き方にもあるので、--runs を渡したときだけ直して知らせる（route）
  "check-timing": { runs: "only" },
};

// 記録の動かし手の名前。記録には前の名前（detour、explore）で残っているので、--drivers で絞るときは新しい名前も受け付ける
const RECORDED = { chaos: "detour", fuzz: "explore" };

const renamed = (args, table) => Object.fromEntries(Object.entries(args).map(([key, value]) => [Object.hasOwn(table, key) ? table[key] : key, value]));

// 前の書き方を、新しい書き方に直す。返すのは { command, sub, args, notice }
function legacy(command, args) {
  const args2 = renamed(args, RENAMED[command] ?? {});
  if (command === "survey" || command === "check-goals" || command === "check-faults") {
    const sub = Object.keys(VERIFY).find((key) => VERIFY[key] === command);
    return { command: "verify", sub, args: args2, notice: `verify ${sub}` };
  }
  if (command === "explore") return { command: "fuzz", args: args2, notice: "fuzz" };
  if (command === "check-timing") return { command: "replay", args: { ...args2, late: undefined }, notice: "replay <記録.json> --late" };
  // trial: 動かし手が寄り道つきだけなら chaos、寄り道つきを含まなければ scenario。混ぜたときは、そのまま流す
  const drivers = String(args2.drivers ?? "random").split(",");
  if (drivers.every((d) => d === "detour")) {
    const { drivers: _, ...rest } = args2;
    return { command: "chaos", args: rest, notice: "chaos" };
  }
  if (!drivers.includes("detour")) {
    return { command: "scenario", args: { ...args2, drivers: drivers.join(",") }, notice: `scenario${drivers.length === 1 ? ` --drivers ${drivers[0]}` : ""}` };
  }
  return { command: "trial", args: args2, notice: "scenario と chaos（Jev とでたらめは scenario、寄り道つきは chaos）" };
}

// argv（node detour.mjs のあと）を、本体の名前（run）と引数に直す。返すのは { run, args, file, notice }。
// run は survey、check-goals、check-faults、scenario、chaos、fuzz、replay、timing、trial（前の書き方で動かし手を混ぜたとき）
export function route(argv, parse) {
  let [command, ...rest] = argv;
  let sub = null;
  let notice = null;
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
    const LEGACY = ["trial", "explore", "survey", "check-goals", "check-faults", "check-timing"];
    if (!LEGACY.includes(command)) {
      throw new Error(`することを選んでください: ${COMMANDS.join("、")}（node detour.mjs scenario --app actual）`);
    }
    const r = legacy(command, args);
    ({ command, args } = r);
    sub = r.sub ?? null;
    notice = `前の書き方です。新しい書き方: node detour.mjs ${r.notice}`;
  } else if (command === "replay" && "runs" in args) {
    // replay の --runs は、前の書き方（回を選ぶ）。新しい書き方は --only
    args = renamed(args, RENAMED.replay);
    notice = "replay で回を選ぶのは --only です（--runs は前の書き方）";
  }
  let run = command === "verify" ? VERIFY[sub] : command;
  if (run === "replay" && "late" in args) {
    const { late: _, ...restArgs } = args;
    args = restArgs;
    run = "timing";
  }
  if (args.drivers !== undefined && (run === "replay" || run === "timing")) {
    args = { ...args, drivers: String(args.drivers).split(",").map((d) => (Object.hasOwn(RECORDED, d) ? RECORDED[d] : d)).join(",") };
  }
  const unknown = Object.keys(args).filter((key) => key !== "app" && !KNOWN[run].includes(key));
  if (unknown.length) {
    const name = command === "verify" ? `verify ${sub}` : run === "timing" ? "replay --late" : command;
    throw new Error(`${name} では使わない引数です: ${unknown.map((k) => `--${k}`).join("、")}（使えるのは ${KNOWN[run].map((k) => `--${k}`).join("、")}）`);
  }
  // scenario と chaos は、試しの本体（src/run-trial.mjs）の動かし手を決めて流す
  if (run === "scenario") {
    const drivers = String(args.drivers ?? "jev,random").split(",");
    const bad = drivers.filter((d) => d !== "jev" && d !== "random");
    if (bad.length) {
      throw new Error(`scenario の --drivers は jev か random です: ${bad.join("、")}（寄り道つきは chaos）`);
    }
    args = { ...args, drivers: drivers.join(",") };
  } else if (run === "chaos") {
    args = { ...args, drivers: "detour" };
  }
  if ((run === "replay" || run === "timing") && !file) {
    throw new Error(`${run === "replay" ? "再生する" : "道筋に使う"}記録（runs/*.json）を渡してください`);
  }
  return { run, args, file, notice };
}
