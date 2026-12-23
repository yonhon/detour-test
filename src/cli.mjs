// コマンドの形（detour.mjs、README.ja.md の「動かし方」）。最初の語で、することを選ぶ:
//   verify fit | goals | faults   道具がアプリに合っているか、目的の判定、異常の確かめの感度を確かめる（Jev は呼ばない）
//   scenario                      目的に向かって、まっすぐ進む（Jev と、比べる相手のでたらめ）。迷いの数を見る
//   chaos                         目的に向かう途中に、寄り道（乱れ）を混ぜる（寄り道つきの Jev）。壊れないかを見る
//   fuzz                          目的なしに、でたらめに動かし、異常を広く探す（Jev は呼ばない）
//   replay <記録.json> [--late]    記録を再生する。--late は、返事の時期を変えて流す（返事の時期の確かめ）
//   compare <基準.json> <新規.json>  2 つの記録を、目的と目印ごとに比べる（アプリを開かないので、--app は要らない）
// route は、コマンドの行を、本体（src/run-*.mjs）の名前と引数に直す。引数なしと --help（-h）は、使い方の一覧（run "help"）。
import { UsageError } from "./args.mjs";
import { t } from "./i18n.mjs";

export const COMMANDS = ["verify", "scenario", "chaos", "fuzz", "replay", "compare"];
export const VERIFY = { fit: "survey", goals: "check-goals", faults: "check-faults" };

// コマンドごとに受け付ける引数（--app は全部）
const KNOWN = {
  survey: ["runs", "steps", "seed", "checks"],
  "check-goals": ["goals", "jobs"],
  "check-faults": ["faults"],
  scenario: ["drivers", "goals", "steps", "runs", "baseline-runs", "seed", "latency", "look-around", "no-look-around", "jobs", "resume"],
  chaos: ["goals", "steps", "runs", "seed", "detour-rate", "fault", "latency", "look-around", "no-look-around", "jobs", "resume"],
  fuzz: ["minutes", "steps", "settled-minutes", "settled-steps", "segment", "fast-segment", "fast-wait", "seed", "quiet", "detour-rate", "shrink", "carry"],
  replay: ["goals", "only", "drivers", "fault", "latency", "force", "jobs"],
  timing: ["goals", "only", "drivers", "forms", "all", "each"],
  compare: ["goals", "drivers"],
};

// argv（node detour.mjs のあと）を、本体の名前（run）と引数に直す。返すのは { run, args, file }（compare は file の代わりに
// files。基準、新規の順の 2 つ）。run は survey、check-goals、check-faults、scenario、chaos、fuzz、replay、timing、compare。使い方の一覧は { run: "help", code }。
// code は終了コードで、--help なら 0、引数なしなら 2（使い方の誤り）。誤りは UsageError で止める
export function route(argv, parse) {
  if (argv.includes("--help") || argv.includes("-h")) {
    return { run: "help", code: 0 };
  }
  if (argv.length === 0) {
    return { run: "help", code: 2 };
  }
  const [command, ...words] = argv;
  let rest = words;
  let sub = null;
  if (command === "verify") {
    sub = rest[0];
    if (!Object.hasOwn(VERIFY, sub)) {
      throw new UsageError(t("cli.verifyWhat", { choices: Object.keys(VERIFY) }));
    }
    rest = rest.slice(1);
  }
  if (!COMMANDS.includes(command)) {
    throw new UsageError(t("cli.command", { choices: COMMANDS }));
  }
  // 記録のファイル。compare は 2 つ（基準、新規の順）を使い、replay は 1 つ目だけを使う
  const records = rest.filter((a) => !a.startsWith("--") && a.endsWith(".json"));
  const file = records[0] ?? null;
  let args = parse(rest.filter((a) => !records.includes(a)));
  let run = command === "verify" ? VERIFY[sub] : command;
  if (run === "replay" && "late" in args) {
    const { late: _, ...restArgs } = args;
    args = restArgs;
    run = "timing";
  }
  const unknown = Object.keys(args).filter((key) => key !== "app" && !KNOWN[run].includes(key));
  if (unknown.length) {
    const name = command === "verify" ? `verify ${sub}` : run === "timing" ? "replay --late" : command;
    throw new UsageError(t("cli.unknownArgs", { name, unknown: unknown.map((k) => `--${k}`), known: KNOWN[run].map((k) => `--${k}`) }));
  }
  // 同時に流す回の数
  if ("jobs" in args && !/^[1-9]\d*$/.test(args.jobs)) {
    throw new UsageError(t("cli.jobs"));
  }
  // 止まった試しの続き（--resume <記録.json>。受け付けるのは scenario と chaos だけ。KNOWN）。引数は記録から取るので、結果を変えない
  // --jobs のほかは受け付けない（src/resume.mjs）
  if ("resume" in args) {
    const others = Object.keys(args).filter((key) => !["app", "resume", "jobs"].includes(key));
    if (others.length) {
      throw new UsageError(t("cli.resumeAlone", { others: others.map((k) => `--${k}`) }));
    }
    if (!file) {
      throw new UsageError(t("cli.recordToResume"));
    }
    return { run, args, file };
  }
  if (run === "compare") {
    if (records.length !== 2) {
      throw new UsageError(t("cli.compareTwo"));
    }
    return { run, args, files: records };
  }
  // scenario と chaos は、試しの本体（src/run-trial.mjs）の動かし手を決めて流す
  if (run === "scenario") {
    // 既定は Jev だけ。でたらめは、Actual・Grocy・field_plan の 58 回で 1 回しか届かず、易しい目的や、Jev がでたらめより届かない
    // 目的を見分ける役目に出番がなかった（2026-12-16）。比べたいときは --drivers jev,random
    const drivers = String(args.drivers ?? "jev").split(",");
    const bad = drivers.filter((d) => d !== "jev" && d !== "random");
    if (bad.length) {
      throw new UsageError(t("cli.drivers", { bad }));
    }
    args = { ...args, drivers: drivers.join(",") };
  } else if (run === "chaos") {
    args = { ...args, drivers: "chaos" };
  }
  if ((run === "replay" || run === "timing") && !file) {
    throw new UsageError(t(run === "replay" ? "cli.recordToReplay" : "cli.recordForPaths"));
  }
  return { run, args, file };
}
