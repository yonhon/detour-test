// 記録の再生（e2e-inc/e2e の項目 5 に倣う）。Jev もでたらめも呼ばずに、記録した回の手をそのままくり返す。
// 迷いや異常を見つけた回を、費用なしで何度でも起こし直し、直したあとに同じ手で確かめるため。
// 手は、要素の表の番号（[e29]）や木の中の位置ではなく、役割と名前と、同じ役割と名前の部品の中での順番で記録して探す。
// 番号と位置は、前の手で行が 1 つ増えるだけでずれる。始めの画面のハッシュが記録と違えば、再生しない（違う画面に同じ手を
// 当てても、同じことは起きない）。ここは画面を読まない部品だけ。ブラウザーで流すのは src/run-replay.mjs。
// 画面と名前は、数字と ID を伏せた形で比べる。Actual のデモは開くたびに金額と口座の ID を作り直す（2026-12-12、
// 同じ手順で開いた最初の画面のハッシュが毎回違った）。日時や ID が変わるアプリでも同じことが起きる。
import { createHash } from "node:crypto";
import { t } from "./i18n.mjs";

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const NUMBER = /-?\d[\d,]*(\.\d+)?/g;

// 数字と ID を伏せる（"Bank of America 2,198.11" も "Bank of America -132.05" も "Bank of America #"。デモの金額は
// 回ごとに符号も変わる）
// 動かし手の前の名前（2026-12-15 までの記録）。chaos は detour、fuzz は explore と書いていた。記録を読むところ
// （src/run-replay.mjs、src/run-timing.mjs の readRecords）で今の名前に読み替え、ほかのコードは今の名前だけを見る
const OLD_DRIVERS = { detour: "chaos", explore: "fuzz" };
export const currentDrivers = (records) => records.map((r) => (Object.hasOwn(OLD_DRIVERS, r.driver) ? { ...r, driver: OLD_DRIVERS[r.driver] } : r));

export const masked = (text) => (text ?? "").replace(UUID, "<id>").replace(NUMBER, "#");

// 画面の形のハッシュ（パスと木の、数字と ID を伏せたもの）
export const shapeHash = (path, tree) => createHash("sha256").update(`${masked(path)}\n${masked(tree)}`).digest("hex").slice(0, 12);

const sameKind = (role, name) => (e) => e.role === role && masked(e.name) === masked(name);

// 対象のない操作（キーと、ブラウザーの戻る・進む。戻る・進むは src/run-explore.mjs の広く探す手）
export const BARE = new Set(["escape", "enter", "back", "forward"]);

// 手を、再生できる形にする。escape、enter、back、forward は操作だけ。ほかは対象の役割・名前と、役割が同じで数字を伏せた名前が同じ部品の
// 中での順番と、入れた値。名前は記録のまま残す（読む人のため）
export function actOf(choice, elements) {
  if (BARE.has(choice.op)) {
    return { op: choice.op };
  }
  const { element, value, append } = choice.target;
  const ordinal = elements.filter(sameKind(element.role, element.name)).indexOf(element);
  return { op: choice.op, role: element.role, name: element.name, ordinal, ...(value === undefined ? {} : { value }), ...(append ? { append: true } : {}) };
}

// 記録した手の対象を、今の画面の要素の表で探す。見つからなければ null
export function findTarget(elements, act) {
  return elements.filter(sameKind(act.role, act.name))[act.ordinal] ?? null;
}

// 記録した手を、手を行う部品（src/act.mjs の perform）に渡す形にする。対象が見つからなければ null
export function choiceOf(act, elements) {
  if (BARE.has(act.op)) {
    return { op: act.op };
  }
  const element = findTarget(elements, act);
  return element ? { op: act.op, target: { element, ...(act.value === undefined ? {} : { value: act.value }), ...(act.append ? { append: true } : {}) } } : null;
}

// 再生する手。記録の steps のうち、画面に何かをした手（選んだ手と寄り道）。
// 合う対象なし・届く前の done・Jev の都合・行き詰まりの申告は、画面に何もしていないので飛ばす
export const replayable = (step) => Boolean(step.act || step.detour);

// 再生できる記録か。act を記録する前（2026-12-12 の結果 12 まで）の記録は、手の形を持たない
export const hasActs = (run) => run.steps.some((step) => step.act);

// 届いたか。記録の結果（stuck、limit など）は動かし手の止め方なので、再生では届いたかだけを比べる
const reachedOf = (result) => (result === "reached" ? "reached" : "not reached");

// 始めの画面の、記録にだけある行と、いまだけある行（伏せた木で比べる。数は limit まで）。記録に木がなければ null
export function startDiff(recorded, now, limit = 5) {
  if (typeof recorded !== "string") {
    return null;
  }
  const a = recorded.split("\n");
  const b = now.split("\n");
  const inA = new Set(a);
  const inB = new Set(b);
  return { onlyRecorded: a.filter((line) => !inB.has(line)).slice(0, limit), onlyNow: b.filter((line) => !inA.has(line)).slice(0, limit) };
}

// 記録の回と、いまのアプリ（src/app.mjs の appInfo）が合うか。別のアプリなら { skip }、版が違えば { warn }、合えば null。
// アプリの情報を記録する前（2026-12-13 より前）の記録は Actual のものなので、名前は比べない
export function appMismatch(run, info) {
  if (run.app?.name && run.app.name !== info.name) {
    return { skip: t("replay.otherApp", { name: run.app.name }) };
  }
  if (run.app?.version && info.version && run.app.version !== info.version) {
    return { warn: t("replay.version", { recorded: run.app.version, now: info.version }) };
  }
  return null;
}

// 1 手の比べ。記録と再生で、手のでき（ok か、できなかったか）と、手のあとの画面の形（shapeHash）が同じか
export function stepMatch(recorded, replayed) {
  const kind = (outcome) => (outcome === "ok" ? "ok" : String(outcome ?? "").split(":")[0]);
  return {
    outcome: kind(recorded.outcome) === kind(replayed.outcome),
    screen: recorded.shape === undefined || recorded.shape === replayed.shape,
  };
}

// 比べる指摘の種類。アプリとは別のサーバーのエラー（external）は、外の都合で出たり出なかったりするので比べない
const kinds = (findings) => [...new Set((findings ?? []).filter((f) => !f.external).map((f) => f.kind))].sort();

// 1 回の再生の言葉。replayed: { result, steps: [{ step, outcome, screen, missing }], findings, startDiffers }
export function replayLine(run, replayed) {
  const head = t("replay.head", { driver: run.driver, goal: run.goal ?? "-", run: run.run });
  if (replayed.startDiffers) {
    const d = replayed.startDiff;
    const lines = d ? `\n  ${t("replay.onlyRecorded")}: ${d.onlyRecorded.join(" / ") || t("common.none")}\n  ${t("replay.onlyNow")}: ${d.onlyNow.join(" / ") || t("common.none")}` : "";
    return `${head}: ${t("replay.startDiffers")}${lines}`;
  }
  if (replayed.error) {
    return `${head}: ${t("replay.toolError", { error: replayed.error })}`;
  }
  const recordedSteps = run.steps.filter(replayable);
  const pairs = replayed.steps.map((s) => ({ s, m: stepMatch(recordedSteps.find((r) => r.step === s.step) ?? {}, s) }));
  const missing = replayed.steps.find((s) => s.missing);
  const parts = [
    t("replay.steps", { now: replayed.steps.length, recorded: recordedSteps.length }),
    t("replay.sameScreen", { n: pairs.filter((p) => p.m.screen).length }),
    t("replay.otherOutcome", { n: pairs.filter((p) => !p.m.outcome).length }),
    t("replay.result", { now: reachedOf(replayed.result), recorded: run.result }),
  ];
  const before = kinds(run.findings).join(", ") || t("common.none");
  const after = kinds(replayed.findings).join(", ") || t("common.none");
  parts.push(before === after ? t("replay.kindsSame", { kinds: after }) : t("replay.kindsDiffer", { before, after }));
  if (missing) {
    parts.push(t("replay.missing", { step: missing.step, target: missing.missing }));
  }
  const firstOff = pairs.find((p) => !p.m.screen);
  if (firstOff) {
    parts.push(t("replay.firstOff", { step: firstOff.s.step }));
  }
  return `${head}: ${parts.join(t("common.listSep"))}`;
}

// 記録どおりに起きたか（始めの画面・全部の手・結果・指摘の種類が同じ）
export function reproduced(run, replayed) {
  if (replayed.startDiffers || replayed.error || replayed.steps.some((s) => s.missing)) {
    return false;
  }
  const recordedSteps = run.steps.filter(replayable);
  return (
    replayed.steps.length === recordedSteps.length &&
    reachedOf(replayed.result) === reachedOf(run.result) &&
    kinds(run.findings).join() === kinds(replayed.findings).join()
  );
}
