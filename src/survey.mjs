// Jev を使う前の下見の、数えてまとめる部品（ブラウザーで回るのは src/run-survey.mjs）。新しいアプリで、Jev の費用を使う前に、
// この道具の試しが成り立つかを見る。見るのは次の 5 つ（README.ja.md の「下見」）。
//   名前のない部品: Jev は名前で部品を選ぶので、名前がないと選べない（Actual の g4・g5 は、名前を補う差分を当てるまで
//                   読めない所があった。2026-12-12 の結果 3）。読み上げを使う人にも分からない部品なので、アプリの指摘にもなる
//   押し損ね:       押せない部品の見分け（src/screen.mjs の hitTest）が、そのアプリの重なり方に合っているか
//   指せない部品:   部品の探し方（src/screen.mjs の locate）が、そのアプリの読み上げの木に合っているか（道具の誤り）
//   覆われた・見えない部品: どれだけ候補から外しているか。いつも覆われている部品は、外しすぎの疑い
//   画面の種類:     でたらめが画面を回れているか（1 種類なら、開き方か待ち方が合っていない）
//   読めない iframe: 中を読めない iframe があれば、その中の部品は Jev に見えない（道具の誤り）
import { t as msg } from "./i18n.mjs";
import { masked } from "./replay.mjs";

// 見立ての目安（Actual で見た値から決めた、おおよその線）
export const LIMITS = {
  failed: 0.05, // 押し損ねの割合。Actual は、見分けを入れたあとで 2〜3%（結果 10〜12）
  toolMiss: 0, // 指せない手。Actual は、引用符の行を読むようにしたあとで 0（結果 11）
  alwaysCovered: 0.8, // 部品が、出た手のこの割合以上で覆われていれば（3 手以上）「いつも覆われている」
};

// 名前のない部品（見えない部品は、Jev の候補にもならないので除く）
export const unnamedOf = (elements) => elements.filter((e) => !e.name && !e.invisible);

// 名前のない部品をまとめる鍵。画面のパス（数字と ID を伏せる）、役割、HTML の様子
export const unnamedKey = (path, role, hint) => `${masked(path)} ${role} ${hintText(hint)}`;

// HTML の様子を 1 行にする（直す所を探す手がかり）
export function hintText(hint) {
  if (!hint) {
    return msg("survey.hint.noHtml");
  }
  const parts = [];
  if (hint.testid) parts.push(`data-testid="${hint.testid}"`);
  if (hint.title) parts.push(`title="${hint.title}"`);
  if (hint.icon) parts.push(msg("survey.hint.icon", { icon: hint.icon }));
  if (hint.text) parts.push(msg("survey.hint.text", { text: hint.text }));
  // HTML でまとめるときは、行ごとに違う data-* の値（品目の名前や ID）を除く（2026-12-13、Grocy の表で同じボタンが行の数だけ並んだ）
  if (!parts.length && hint.html) parts.push(masked(hint.html.replace(/ data-[\w-]+="[^"]*"/g, "")));
  return parts.join(msg("common.listSep")) || msg("survey.hint.none");
}

// 名前のない部品の表示。まとめる鍵（hintText）に、1 つ目の近くの文字を添える（鍵には入れない。行ごとに違うので）
export const hintLine = (hint) => `${hintText(hint)}${hint?.near ? msg("survey.hint.near", { near: masked(hint.near) }) : ""}`;

// 押し損ねのわけを、Playwright の待ち切れの理由から分ける。返すのはわけの id（表示は failReasonText）
export function failReason(outcome) {
  if (typeof outcome !== "string" || !outcome.startsWith("failed")) {
    return null;
  }
  if (/intercepts pointer events/.test(outcome)) return "covered";
  if (/not visible|is not visible/.test(outcome)) return "invisible";
  if (/outside of the viewport/.test(outcome)) return "offscreen";
  if (/not enabled|disabled/.test(outcome)) return "disabled";
  if (/not editable|is not an <input>/.test(outcome)) return "notEditable";
  if (/Cannot type text into input|Malformed value|選べる項目にない|is not one of the options/.test(outcome)) return VALUE_MISMATCH;
  return "other";
}

export const failReasonText = (id) => msg(`survey.fail.${id}`);

// 値が欄に合わない（数の欄に文字、選ぶ欄に項目にない値）。下見は目的の値を手当たり次第に入れるので起きる。
// 押せるかの見分けの誤りではないので、押し損ねの割合には入れない（2026-12-13、Grocy で 9 手のうち 8 手）
export const VALUE_MISMATCH = "mismatch";
const isMiss = (s) => {
  const reason = failReason(s.outcome);
  return reason !== null && reason !== VALUE_MISMATCH;
};

const count = (list) => {
  const m = new Map();
  for (const x of list) m.set(x, (m.get(x) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
};

// 部品の呼び名（役割と名前）
export const label = (e) => `${e.role} "${e.name ?? ""}"`;

// 手ごとの見たもの（steps）をまとめる。step の形:
//   { path, shape, usable, present: [呼び名], covered: [{ role, name }], invisible, unnamed: [{ key, role, hint }], op, outcome, chosen }
//   present は、見えない部品を除いた部品の呼び名（label）。いつも覆われている部品の割合の分母
export function surveyTally(steps) {
  const acts = steps.filter((s) => s.op);
  const taps = acts.filter((s) => s.op !== "escape" && s.op !== "enter");
  const failed = acts.filter(isMiss);
  const mismatched = acts.filter((s) => failReason(s.outcome) === VALUE_MISMATCH);
  const toolMiss = acts.filter((s) => s.outcome === "tool-miss");
  const unreadFrames = steps.filter((s) => (s.unreadFrames ?? 0) > 0);
  const shapes = new Map();
  for (const s of steps) {
    if (!shapes.has(s.shape)) shapes.set(s.shape, masked(s.path));
  }
  const unnamed = new Map();
  for (const s of steps) {
    for (const u of s.unnamed) {
      const entry = unnamed.get(u.key) ?? { path: masked(s.path), role: u.role, hint: u.hint, steps: 0 };
      entry.steps += 1;
      unnamed.set(u.key, entry);
    }
  }
  // いつも覆われている部品: 出た手のうち、覆われていた手の割合が大きいもの（役割と名前で数える）
  const present = new Map(count(steps.flatMap((s) => [...new Set(s.present ?? [])])));
  const coveredBy = count(steps.flatMap((s) => [...new Set(s.covered.map(label))]));
  const alwaysCovered = coveredBy
    .filter(([l, n]) => n >= 3 && n >= (present.get(l) ?? n) * LIMITS.alwaysCovered)
    .map(([l, n]) => ({ label: l, steps: n, present: present.get(l) ?? n }));
  const checks = steps.flatMap((s) => s.coveredChecks ?? []).filter((c) => c.clickable !== null);
  const usable = steps.reduce((sum, s) => sum + s.usable, 0);
  const unnamedSeen = steps.reduce((sum, s) => sum + s.unnamed.length, 0);
  return {
    steps: steps.length,
    acts: acts.length,
    taps: taps.length,
    screens: shapes.size,
    paths: count([...shapes.values()]),
    usableAvg: steps.length ? usable / steps.length : 0,
    unnamed: [...unnamed.values()].sort((a, b) => b.steps - a.steps),
    unnamedShare: usable + unnamedSeen ? unnamedSeen / (usable + unnamedSeen) : 0,
    failed: failed.length,
    failReasons: count(failed.map((s) => failReason(s.outcome))),
    failedSamples: [...new Set(failed.map((s) => s.chosen))].slice(0, 5),
    mismatched: mismatched.length,
    mismatchedSamples: [...new Set(mismatched.map((s) => s.chosen))].slice(0, 3),
    toolMiss: toolMiss.length,
    unreadFrames: unreadFrames.length,
    unreadFramePaths: count(unreadFrames.map((s) => masked(s.path))),
    toolMissSamples: [...new Set(toolMiss.map((s) => s.chosen))].slice(0, 5),
    coveredAvg: steps.length ? steps.reduce((sum, s) => sum + s.covered.length, 0) / steps.length : 0,
    invisibleAvg: steps.length ? steps.reduce((sum, s) => sum + s.invisible, 0) / steps.length : 0,
    alwaysCovered,
    coveredChecked: checks.length,
    coveredClickable: checks.filter((c) => c.clickable).map((c) => c.label),
  };
}

const pct = (x) => `${(x * 100).toFixed(1)}%`;

// 覆われたと見て外した部品の見立て。試し押しで押せた部品があれば、見分けが外しすぎている（Jev から正しい手を隠す）
function coveredVerdict(tl) {
  const always = tl.alwaysCovered.length ? msg("survey.alwaysCovered", { list: tl.alwaysCovered.map((c) => msg("survey.labelSteps", c)).join(msg("common.listSep")) }) : "";
  if (tl.coveredChecked === 0) {
    return always
      ? { ok: false, line: msg("survey.v.coveredUnchecked", { always }) }
      : { ok: true, line: msg("survey.v.coveredNone") };
  }
  if (tl.coveredClickable.length === 0) {
    return { ok: true, line: msg("survey.v.coveredOk", { checked: tl.coveredChecked, always }) };
  }
  return {
    ok: false,
    line: msg("survey.v.coveredBad", { checked: tl.coveredChecked, clickable: tl.coveredClickable.length, list: tl.coveredClickable.slice(0, 5).join(msg("common.listSep")), always }),
  };
}

// 見立て。{ ok, line } の並び。ok が false のものが、Jev を流す前に見ること
export function surveyVerdicts(tl) {
  const failedRate = tl.acts ? tl.failed / tl.acts : 0;
  return [
    tl.screens <= 1
      ? { ok: false, line: msg("survey.v.oneScreen") }
      : { ok: true, line: msg("survey.v.screens", { n: tl.screens }) },
    tl.unnamed.length === 0
      ? { ok: true, line: msg("survey.v.unnamedNone") }
      : {
          ok: false,
          line: msg("survey.v.unnamed", { n: tl.unnamed.length, share: pct(tl.unnamedShare) }),
        },
    failedRate <= LIMITS.failed
      ? { ok: true, line: msg("survey.v.failedOk", { failed: tl.failed, acts: tl.acts, rate: pct(failedRate), limit: pct(LIMITS.failed) }) }
      : { ok: false, line: msg("survey.v.failedBad", { failed: tl.failed, acts: tl.acts, rate: pct(failedRate), limit: pct(LIMITS.failed) }) },
    tl.toolMiss <= LIMITS.toolMiss
      ? { ok: true, line: msg("survey.v.toolMissNone") }
      : { ok: false, line: msg("survey.v.toolMiss", { n: tl.toolMiss }) },
    coveredVerdict(tl),
    tl.unreadFrames === 0
      ? { ok: true, line: msg("survey.v.framesNone") }
      : {
          ok: false,
          line: msg("survey.v.frames", { n: tl.unreadFrames, list: tl.unreadFramePaths.map(([p, n]) => `${p} ${n}`).join(msg("common.listSep")) }),
        },
  ];
}

// 下見の報告
export function surveyReport(tl, info) {
  const lines = [];
  lines.push(msg("survey.r.head", { name: info.name, version: info.version, steps: tl.steps, acts: tl.acts }));
  lines.push(msg("survey.r.screens", { n: tl.screens, list: tl.paths.map(([p, n]) => `${p} ${n}`).join(msg("common.listSep")), usable: tl.usableAvg.toFixed(1) }));
  lines.push(msg("survey.r.covered", { covered: tl.coveredAvg.toFixed(1), invisible: tl.invisibleAvg.toFixed(1) }));
  if (tl.unnamed.length) {
    lines.push("", msg("survey.r.unnamedHead"));
    for (const u of tl.unnamed.slice(0, 20)) {
      lines.push(`  ${u.path} ${u.role}: ${hintLine(u.hint)}${msg("survey.r.steps", { n: u.steps })}`);
    }
    if (tl.unnamed.length > 20) lines.push(`  ${msg("survey.r.more", { n: tl.unnamed.length - 20 })}`);
  }
  if (tl.failed) {
    lines.push("", msg("survey.r.failReasons", { list: tl.failReasons.map(([r, n]) => `${failReasonText(r)} ${n}`).join(msg("common.listSep")) }));
    for (const c of tl.failedSamples) lines.push(`  ${c}`);
  }
  if (tl.mismatched) {
    lines.push("", msg("survey.r.mismatched", { n: tl.mismatched }));
    for (const c of tl.mismatchedSamples) lines.push(`  ${c}`);
  }
  if (tl.toolMiss) {
    lines.push("", msg("survey.r.toolMiss"));
    for (const c of tl.toolMissSamples) lines.push(`  ${c}`);
  }
  lines.push("", msg("survey.r.verdicts"));
  for (const v of surveyVerdicts(tl)) {
    lines.push(`  ${v.ok ? "○" : "△"} ${v.line}`);
  }
  return lines.join("\n");
}
