// 返事の時期の確かめ（src/timing.mjs、src/run-timing.mjs）の決め事のテスト（画面なし）。全体は、作り物のアプリで timing-bug、
// timing-fixed、timing-origin の test.mjs が見る
import assert from "node:assert/strict";
import { test } from "node:test";
import { pickRuns } from "../src/run-timing.mjs";
import { changeOf, confirmWriteFinding, contentDiff, deltaOf, inputChangeKind, newFindings, planProbes, repeatWriteFinding, stableKeys, writeFinding } from "../src/timing.mjs";

// 行の数の違いだけを持つ手（足された行は中身なし）
const changeFrom = (delta) => Object.fromEntries(Object.entries(delta).map(([t, d]) => [t, { added: Array.from({ length: d }, () => ({})), removed: [] }]));
const step = (op, xhr, delta = {}, shape = "s") => ({ op, xhr, delta, change: changeFrom(delta), shape });

test("どの手で試すかを、対照の 2 回から決める", () => {
  const a = [step("tap", 1), step("tap", 0), step("type", 0), step("type", 6), step("tap", 2, { items: 1 }), step("tap", 1, { items: 1 }, "x")];
  const b = [step("tap", 1), step("tap", 0), step("type", 0), step("type", 5), step("tap", 2, { items: 1 }), step("tap", 1, { items: 2 }, "y")];
  const plan = planProbes(a, b);
  // 打つ手 2 の前で問い合わせた最も近い手は 0。打つ手 3 は、前の窓（0〜2）と重ならない範囲に問い合わせた手がない
  assert.deepEqual(plan.late, [{ from: 0, to: 2 }]);
  assert.deepEqual(plan.reversed, [3]);
  // 2 回で行の数の変わり方が違う手（5）は、比べられないので試さない
  assert.deepEqual(plan.writes, [4]);
  assert.deepEqual(plan.stableShape, [0, 1, 2, 3, 4]);
});

test("同じ道筋の回は、最初の 1 回だけ使う", () => {
  const act = (name, ordinal = 0, value) => ({ act: { op: value === undefined ? "tap" : "type", role: "button", name, ordinal, ...(value === undefined ? {} : { value }) } });
  const run = (driver, goal, n, steps, result = "reached") => ({ driver, goal, run: n, result, steps });
  const records = [
    run("jev", "g1", 1, [act("Save 12.50")]),
    // 名前の数字だけが違う（デモの金額）のは、同じ道筋
    run("jev", "g1", 2, [act("Save 8.00")]),
    // 順番が違えば、別の道筋
    run("jev", "g1", 3, [act("Save 12.50", 1)]),
    // 入れた値が違えば、別の道筋
    run("jev", "g1", 4, [act("Amount", 0, "2")]),
    run("jev", "g1", 5, [act("Amount", 0, "3")]),
    // 目的が違えば、別の道筋
    run("jev", "g2", 1, [act("Save 12.50")]),
    // 届かなかった回は、既定では使わない
    run("random", "g1", 1, [act("Save 12.50")], "limit"),
  ];
  const info = { name: "x" };
  const { use, skipped } = pickRuns(records, {}, info);
  assert.deepEqual(use.map((r) => `${r.goal}#${r.run}`), ["g1#1", "g1#3", "g1#4", "g1#5", "g2#1"]);
  assert.match(skipped.join("\n"), /jev g1 run2: jev g1 run1 と同じ道筋/);
  assert.equal(pickRuns(records, { each: undefined }, info).use.length, 6);
});

test("行の数の違いと、書いた手の比べ", () => {
  assert.deepEqual(deltaOf({ items: [1], logs: [1, 2] }, { items: [1, 2], logs: [1, 2] }), { items: 1 });
  assert.equal(deltaOf(null, { items: [] }), null);
  const w = (delta) => ({ delta, change: changeFrom(delta) });
  assert.equal(writeFinding("double-action", w({ items: 1 }), w({ items: 1 }), "x"), null);
  assert.equal(writeFinding("double-action", w({ items: 1 }), w({ items: 2 }), "x").kind, "double-action");
  // 2 回押して少なくなったのは、二重ではない
  assert.equal(writeFinding("double-action", w({ items: 1, logs: 1 }), w({ items: 1 }), "x"), null);
  assert.equal(writeFinding("navigate-away", w({ items: 1, logs: 1 }), w({ items: 1 }), "x").kind, "write-mismatch");
  // 何も書かれなかったのは、取り消しと同じ（記録だけ）
  assert.equal(writeFinding("navigate-away", w({ items: 1, logs: 1 }), w({}), "x").kind, "write-lost");
  // 写しがなければ比べない
  assert.equal(writeFinding("navigate-away", w({ items: 1 }), { delta: null, change: null }, "x"), null);
});

test("待つ間の 2 回押しが、返事を待って 2 回押したときと同じなら、押すたびに書く手とみる", () => {
  const w = (delta) => ({ delta, change: changeFrom(delta) });
  const f = writeFinding("double-action", w({ beds: 1 }), w({ beds: 2 }), "x");
  assert.equal(f.kind, "double-action");
  // 足すボタン: 待って 2 回押しても 2 本
  assert.equal(repeatWriteFinding(f, w({ beds: 2 }), w({ beds: 2 }), "x").kind, "repeat-write");
  // 保存ボタン: 待って 2 回押すと 2 回目は押せず 1 件。待つ間の 2 件は二重
  assert.equal(repeatWriteFinding(f, w({ beds: 1 }), w({ beds: 2 }), "x").kind, "double-action");
  // 比べの回がそこまで進めなければ、もとの指摘のまま
  assert.equal(repeatWriteFinding(f, undefined, w({ beds: 2 }), "x").kind, "double-action");
});

test("足された行と消えた行。中身の書き換えは両方に出る", () => {
  const before = { stock: [{ id: 1, amount: 5 }], logs: [{ id: 1 }] };
  const after = { stock: [{ amount: 4, id: 1 }, { id: 2, amount: 1 }], logs: [{ id: 1 }] };
  assert.deepEqual(changeOf(before, after), { stock: { added: [{ amount: 4, id: 1 }, { id: 2, amount: 1 }], removed: [{ id: 1, amount: 5 }] } });
  // 欄の順が違うだけの行は、同じ行
  assert.deepEqual(changeOf({ t: [{ a: 1, b: 2 }] }, { t: [{ b: 2, a: 1 }] }), {});
  assert.equal(changeOf(null, after), null);
});

test("対照の 2 回で同じだった欄だけ、中身を比べる", () => {
  const row = (id, amount, at = "2026-12-13 10:00:01") => ({ id, amount, at, note: "x" });
  const change = (...rows) => ({ stock: { added: rows, removed: [row("u0", 5)] } });
  // ID は 2 回で違うので外れる。日時は同じ値でも外れる
  const stable = stableKeys(change(row("u1", 4)), change(row("u2", 4)));
  assert.deepEqual(stable, { stock: { added: ["amount", "note"], removed: ["amount", "id", "note"] } });
  assert.equal(contentDiff(change(row("u1", 4)), change(row("u3", 4, "2026-12-13 10:05:00")), stable), null);
  assert.match(contentDiff(change(row("u1", 4)), change(row("u3", 3)), stable), /stock の足された行.*amount: 対照 4、試した回 3/);
  // 変わった行の数が違えば、中身は比べない（数の違いとして別に見る）
  assert.equal(contentDiff(change(row("u1", 4)), change(row("u3", 3), row("u4", 1)), stable), null);
});

test("行の数が同じで中身が違えば、二重や移ったときの違いとして指摘する", () => {
  const w = (amount) => ({ delta: {}, change: { stock: { added: [{ id: 1, amount }], removed: [{ id: 1, amount: 5 }] } } });
  const stable = stableKeys(w(4).change, w(4).change);
  assert.equal(writeFinding("double-action", w(4), w(4), "x", stable), null);
  // 数を 2 回引いた
  assert.match(writeFinding("double-action", w(4), w(3), "x", stable).detail, /書いた中身が 1 回のときと違う.*amount/);
  assert.match(writeFinding("navigate-away", w(4), w(3), "x", stable).detail, /書いた中身が移らないときと違う/);
  assert.equal(writeFinding("navigate-away", w(4), w(3), "x", stable).kind, "write-mismatch");
  // 書き換えが届かなかった
  assert.equal(writeFinding("navigate-away", w(4), { delta: {}, change: {} }, "x", stable).kind, "write-lost");
  // 行の数が違う指摘は確かめ直さない。行の数が同じで中身だけ違う指摘は、確かめ直す印が付く
  assert.equal(writeFinding("navigate-away", w(4), w(3), "x", stable).soft, true);
  const more = { delta: { stock: 1 }, change: { stock: { added: [{ id: 1, amount: 4 }, { id: 2, amount: 1 }], removed: [{ id: 1, amount: 5 }] } } };
  assert.equal(writeFinding("double-action", w(4), more, "x", stable).soft, undefined);
});

test("中身だけの違いは、確かめ直してから異常とする", () => {
  const w = (amount) => ({ delta: {}, change: { stock: { added: [{ id: 1, amount }], removed: [{ id: 1, amount: 5 }] } } });
  const stable = stableKeys(w(4).change, w(4).change);
  const f = writeFinding("navigate-away", w(4), w(3), "x", stable);
  // くり返し、対照も揺れない
  assert.equal(confirmWriteFinding(f, w(4), w(3), w(4), "x", stable).kind, "write-mismatch");
  // 確かめ直すと違いが出ない（乱数で書く欄が、たまたま違った）
  assert.equal(confirmWriteFinding(f, w(4), w(4), w(4), "x", stable).kind, "data-unsteady");
  // 対照の 3 回目も違う
  assert.match(confirmWriteFinding(f, w(4), w(3), w(2), "x", stable).detail, /対照の 3 回目も 1 回目と違った/);
  // 確かめ直しの回が進めなかった
  assert.equal(confirmWriteFinding(f, w(4), undefined, w(4), "x", stable).kind, "data-unsteady");
});

test("書き換わりの分け方と、対照に出た指摘を除くこと", () => {
  assert.equal(inputChangeKind({ connected: true, before: ["Ready"], after: ["Ready"] }), "input-changed");
  assert.equal(inputChangeKind({ connected: true, before: [], after: ["Amount reset to 1"] }), "input-changed-notified");
  assert.equal(inputChangeKind({ connected: false, before: [], after: [] }), "input-recreated");
  const control = { findings: [{ kind: "console", detail: "x" }] };
  assert.deepEqual(newFindings([{ kind: "console", detail: "x" }, { kind: "exception", detail: "y" }], [control]), [{ kind: "exception", detail: "y" }]);
});
