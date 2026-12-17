// 下見のまとめ（src/survey.mjs）のテスト。手ごとの見たものは手で書いたもの
import assert from "node:assert/strict";
import { test } from "./test-api.mjs";
import { failReason, failReasonText, hintLine, hintText, label, surveyReport, surveyTally, surveyVerdicts, unnamedKey, unnamedOf } from "../src/survey.mjs";

const step = (over = {}) => ({ path: "/budget", shape: "s1", usable: 10, present: [], covered: [], invisible: 0, unnamed: [], op: "tap", chosen: 'tap [e1] button "A"', outcome: "ok", ...over });

test("名前のない部品は、見えない部品を除く", () => {
  const els = [{ role: "button", name: "" }, { role: "button" }, { role: "button", name: "", invisible: true }, { role: "link", name: "Budget" }];
  assert.equal(unnamedOf(els).length, 2);
});

test("名前のない部品は、画面（数字と ID を伏せる）・役割・HTML の様子でまとめる", () => {
  assert.equal(unnamedKey("/accounts/ec904b85-d799-4cf1-8fd3-8226364912b2", "button", { testid: "more" }), '/accounts/<id> button data-testid="more"');
  assert.equal(hintText({ title: "Close", icon: "#x" }), 'title="Close"、アイコン #x');
  assert.equal(hintText({ html: '<button class="a1">' }), '<button class="a#">');
  // HTML でまとめるとき、行ごとに違う data-* の値は除く
  assert.equal(hintText({ html: '<a class="btn" data-product-name="Eggs" href="#">' }), hintText({ html: '<a class="btn" data-product-name="Milk" href="#">' }));
  assert.equal(hintText(null), "（HTML を読めない）");
  assert.equal(hintLine({ icon: "hover-visible", near: "Food 120.00" }), 'アイコン hover-visible、近くの文字 "Food #" など');
});

test("押し損ねのわけを、待ち切れの理由で分ける", () => {
  assert.equal(failReason("ok"), null);
  assert.equal(failReason("tool-miss"), null);
  assert.equal(failReason("failed: Timeout / - <div> intercepts pointer events"), "covered");
  assert.equal(failReason("failed: Timeout / - element is not visible"), "invisible");
  assert.equal(failReason("failed: Timeout"), "other");
  assert.equal(failReason("failed: locator.fill: Error: Element is not an <input>, <textarea> or [contenteditable] element"), "notEditable");
  assert.equal(failReason("failed: locator.fill: Error: Cannot type text into input[type=number]"), "mismatch");
  assert.equal(failReason('failed: 選べる項目にない値 "Milk"（All、Fridge）'), "mismatch");
  assert.equal(failReason('failed: "Milk" is not one of the options (All, Fridge)'), "mismatch");
});

test("値が欄に合わない手は、押し損ねに数えず、別に知らせる", () => {
  const t = surveyTally([
    step({ outcome: "failed: locator.fill: Error: Cannot type text into input[type=number]", chosen: 'type [e3] spinbutton "Price" <- "Milk"' }),
    step({ shape: "s2" }),
  ]);
  assert.equal(t.failed, 0);
  assert.equal(t.mismatched, 1);
  assert.ok(surveyVerdicts(t).every((v) => v.ok));
  assert.match(surveyReport(t, { name: "demo" }), /値が欄に合わなかった手: 1（押し損ねには数えない）\n  type \[e3\] spinbutton "Price" <- "Milk"/);
});

test("surveyTally は、画面の種類・名前のない部品・押し損ね・指せない手・覆われた部品を数える", () => {
  const u = { key: "/budget button x", role: "button", hint: { testid: "x" } };
  const t = surveyTally([
    step({ unnamed: [u], present: [label({ role: "button", name: "Unpin" })], covered: [{ role: "button", name: "Unpin" }] }),
    step({ shape: "s2", path: "/accounts/1", unnamed: [u], present: ['button "Unpin"'], covered: [{ role: "button", name: "Unpin" }], outcome: "failed: x / - <a> intercepts pointer events" }),
    step({ present: ['button "Unpin"'], covered: [{ role: "button", name: "Unpin" }], outcome: "tool-miss", chosen: 'tap [e9] button "B"' }),
    step({ present: ['button "Other"'], op: "escape", chosen: "press Escape" }),
  ]);
  assert.equal(t.screens, 2);
  assert.deepEqual(t.paths, [["/budget", 1], ["/accounts/#", 1]]);
  assert.equal(t.unnamed.length, 1);
  assert.equal(t.unnamed[0].steps, 2);
  assert.equal(t.unnamedShare, 2 / 42);
  assert.equal(t.failed, 1);
  assert.deepEqual(t.failReasons, [["covered", 1]]);
  assert.equal(t.toolMiss, 1);
  assert.deepEqual(t.toolMissSamples, ['tap [e9] button "B"']);
  assert.deepEqual(t.alwaysCovered, [{ label: 'button "Unpin"', steps: 3, present: 3 }]);
  assert.equal(t.coveredAvg, 0.75);
});

test("見立ては、目安を超えたものに △ を付ける", () => {
  const good = surveyTally([step(), step({ shape: "s2" })]);
  assert.ok(surveyVerdicts(good).every((v) => v.ok));
  const stuck = surveyTally([step(), step()]);
  assert.match(surveyVerdicts(stuck).find((v) => !v.ok).line, /1 つの画面から出られなかった/);
  const bad = surveyTally([step({ outcome: "failed: x" }), step({ shape: "s2" })]);
  assert.match(surveyVerdicts(bad).find((v) => !v.ok).line, /押し損ねが 1 \/ 2 手（50\.0%）で、目安（5\.0%）を超える/);
  const report = surveyReport(bad, { name: "demo", version: "abc" });
  assert.match(report, /^下見: demo（abc）、2 手/);
  assert.match(report, /△ 押し損ね/);
  assert.match(report, /○ 名前のない部品はなかった/);
});

// 覆われた部品の見立て（試し押しの結果を言う行）
const covered = (t) => surveyVerdicts(t).find((v) => /試し押し|覆われたと見て外した部品はなかった/.test(v.line));

test("覆われたと見て外した部品の試し押しで、押せたものがあれば外しすぎと言う", () => {
  const none = surveyTally([step({ coveredChecks: [{ label: 'button "Unpin"', clickable: false }] }), step({ shape: "s2" })]);
  assert.equal(none.coveredChecked, 1);
  assert.match(covered(none).line, /1 個試し押しし、どれも押せなかった/);
  assert.ok(covered(none).ok);
  const over = surveyTally([step({ coveredChecks: [{ label: 'button "A"', clickable: true }, { label: 'button "B"', clickable: null }] }), step({ shape: "s2" })]);
  assert.equal(over.coveredChecked, 1);
  assert.match(covered(over).line, /1 個は押せた（button "A"）。押せない部品の見分けが外しすぎている/);
});

test("中を読めない iframe が出た手があれば、△ にする", () => {
  const ok = surveyTally([step(), step({ shape: "s2" })]);
  assert.match(surveyVerdicts(ok).at(-1).line, /中を読めない iframe はなかった/);
  const bad = surveyTally([step({ unreadFrames: 1, path: "/shoppinglist" }), step({ shape: "s2" })]);
  const v = surveyVerdicts(bad).at(-1);
  assert.equal(v.ok, false);
  assert.match(v.line, /中を読めない iframe が 1 手で出た（\/shoppinglist 1）/);
});

// ここから下は、Mutation testing（mutation/）で、テストが気づかなかった所をふさぐテスト（2026-12-17）

test("hintText: 手がかりを決まった順で並べ、HTML は手がかりがないときだけ使う", () => {
  assert.equal(hintText({ testid: "a", title: "b", icon: "c", text: "d" }), 'data-testid="a"、title="b"、アイコン c、中の文字 "d"');
  assert.equal(hintText({ title: "b", html: "<button>" }), 'title="b"');
  assert.equal(hintText({ html: '<a data-x="1" class="b" data-y="2">' }), '<a class="b">', "data-* はいくつあっても除く");
  assert.equal(hintText({}), "（手がかりなし）");
  assert.equal(hintLine({ title: "b" }), 'title="b"', "近くの文字がなければ添えない");
  assert.equal(hintLine(null), "（HTML を読めない）");
});

test("failReason: 文字でない手のできと、画面の外・押せない状態・入れられない部品を分ける", () => {
  assert.equal(failReason(undefined), null);
  assert.equal(failReason("failed: Timeout / - element is outside of the viewport"), "offscreen");
  assert.equal(failReason("failed: Timeout / - element is not enabled"), "disabled");
  assert.equal(failReason("failed: Timeout / - element is disabled"), "disabled");
  assert.equal(failReason("failed: Timeout / - element is not editable"), "notEditable");
  assert.equal(failReason("failed: Malformed value"), "mismatch");
  assert.equal(failReasonText("covered"), "ほかの部品が上に重なっていた");
});

test("surveyTally: 画面の種類は最初のパスで呼び、多い順に並べる。始めの画面は手に数えない", () => {
  const t = surveyTally([
    step({ op: undefined, chosen: undefined }),
    step({ shape: "s1", path: "/other" }),
    step({ shape: "s2", path: "/b" }),
    step({ shape: "s3", path: "/b" }),
  ]);
  assert.equal(t.steps, 4);
  assert.equal(t.acts, 3);
  assert.deepEqual(t.paths, [["/b", 2], ["/budget", 1]]);
});

test("surveyTally: いつも覆われている部品は、3 手以上で、出た手の 8 割以上", () => {
  const covered = (name) => ({ role: "button", name });
  const steps = [];
  // A: 5 回出て 4 回覆われた（8 割ちょうど）、B: 4 回出て 3 回（7 割 5 分）、C: 2 回出て 2 回、D: 出た記録がなく 3 回
  for (let i = 0; i < 5; i += 1) {
    const cover = [];
    if (i < 4) cover.push(covered("A"));
    if (i < 3) cover.push(covered("B"), covered("D"));
    if (i < 2) cover.push(covered("C"));
    steps.push(step({ present: ['button "A"', 'button "A"', ...(i < 4 ? ['button "B"'] : []), ...(i < 2 ? ['button "C"'] : [])], covered: cover }));
  }
  steps.push(step({ present: undefined, covered: [] }));
  const t = surveyTally(steps);
  assert.deepEqual(t.alwaysCovered, [
    { label: 'button "A"', steps: 4, present: 5 },
    { label: 'button "D"', steps: 3, present: 3 },
  ]);
});

test("surveyTally: 平均と割合と見本。手がないときは 0", () => {
  const u = (key, n) => ({ key, role: "button", hint: { testid: key } });
  const t = surveyTally([
    step({ usable: 6, invisible: 2, covered: [{ role: "button", name: "x" }], unnamed: [u("a"), u("b")], outcome: "failed: Timeout", chosen: "tap 1" }),
    step({ usable: 2, invisible: 1, unnamed: [u("b")], outcome: "failed: Timeout", chosen: "tap 1" }),
    ...[2, 3, 4, 5, 6, 7].map((n) => step({ usable: 0, outcome: "failed: Timeout", chosen: `tap ${n}` })),
    ...[1, 2, 3, 4].map((n) => step({ usable: 0, outcome: "failed: Malformed value", chosen: `type ${n}` })),
    step({ usable: 0, outcome: "tool-miss", chosen: "tap 9" }),
    step({ usable: 0, outcome: "tool-miss", chosen: "tap 9" }),
  ]);
  assert.equal(t.usableAvg, 8 / 14);
  assert.equal(t.coveredAvg, 1 / 14);
  assert.equal(t.invisibleAvg, 3 / 14);
  assert.deepEqual(t.unnamed.map((x) => [x.hint.testid, x.steps]), [["b", 2], ["a", 1]]);
  assert.equal(t.unnamedShare, 3 / 11);
  assert.deepEqual(t.failedSamples, ["tap 1", "tap 2", "tap 3", "tap 4", "tap 5"]);
  assert.deepEqual(t.mismatchedSamples, ["type 1", "type 2", "type 3"]);
  assert.deepEqual(t.toolMissSamples, ["tap 9"]);
  const empty = surveyTally([]);
  assert.deepEqual([empty.usableAvg, empty.coveredAvg, empty.invisibleAvg, empty.unnamedShare], [0, 0, 0, 0]);
});

// 見立てと報告は、まとめ（tl）を手で書いて確かめる
const tally = (over = {}) => ({
  steps: 2, acts: 2, screens: 2, paths: [["/a", 1], ["/b", 1]], usableAvg: 1, coveredAvg: 0, invisibleAvg: 0, unnamed: [], unnamedShare: 0,
  failed: 0, failReasons: [], failedSamples: [], mismatched: 0, mismatchedSamples: [], toolMiss: 0, toolMissSamples: [], unreadFrames: 0, unreadFramePaths: [],
  alwaysCovered: [], coveredChecked: 0, coveredClickable: [], ...over,
});
const lines = (tl) => surveyVerdicts(tl).map((v) => `${v.ok ? "○" : "△"} ${v.line}`);

test("見立て: 押し損ねは目安ちょうどまでは ○。手がなければ 0%。名前のない部品と指せない部品は数を言う", () => {
  assert.ok(lines(tally({ acts: 20, failed: 1 }))[2].startsWith("○ 押し損ねは 1 / 20 手（5.0%）で、目安（5.0%）以内"));
  assert.ok(lines(tally({ acts: 0, failed: 0 }))[2].startsWith("○ 押し損ねは 0 / 0 手（0.0%）"));
  assert.ok(lines(tally({ unnamed: [{}, {}], unnamedShare: 0.125 }))[1].startsWith("△ 名前のない部品が 2 種類ある（出た部品の 12.5%）。"));
  assert.ok(lines(tally({ toolMiss: 2 }))[3].startsWith("△ 指せない部品が 2 手あった。"));
  assert.ok(lines(tally({ unreadFrames: 2, unreadFramePaths: [["/a", 1], ["/b", 1]] }))[5].includes("（/a 1、/b 1）"));
});

test("見立て: いつも覆われている部品は、試し押しをしていなければ △、試して押せなければ ○ のまま添える", () => {
  const always = [{ label: 'button "A"', steps: 4, present: 5 }, { label: 'button "B"', steps: 3, present: 3 }];
  assert.equal(lines(tally({ alwaysCovered: always }))[4], '△ いつも覆われている部品: button "A" 4/5 手、button "B" 3/3 手。試し押しで確かめていないので、本当に押せないかを確かめる（押せるなら、見分けが外しすぎている）');
  assert.equal(lines(tally({ alwaysCovered: always, coveredChecked: 2 }))[4], '○ 覆われたと見て外した部品を 2 個試し押しし、どれも押せなかった（外しすぎはない）。いつも覆われている部品: button "A" 4/5 手、button "B" 3/3 手。');
  const clickable = ["a", "b", "c", "d", "e", "f"].map((x) => `button "${x}"`);
  assert.ok(lines(tally({ coveredChecked: 6, coveredClickable: clickable }))[4].startsWith('△ 覆われたと見て外した部品を 6 個試し押しし、6 個は押せた（button "a"、button "b"、button "c"、button "d"、button "e"）。'));
});

test("報告: 見出しの行、名前のない部品（20 種類まで）、押し損ね、値の合わない手、指せない手、見立ての順", () => {
  const unnamed = Array.from({ length: 21 }, (_, i) => ({ path: "/a", role: "button", hint: { testid: `u${i}` }, steps: 21 - i }));
  const report = surveyReport(
    tally({
      steps: 6, acts: 5, paths: [["/a", 4], ["/b", 2]], usableAvg: 10.4, coveredAvg: 0.5, invisibleAvg: 1, unnamed, unnamedShare: 0.1,
      failed: 1, failReasons: [["covered", 1], ["other", 2]], failedSamples: ["tap x"], mismatched: 1, mismatchedSamples: ["type y"], toolMiss: 1, toolMissSamples: ["tap z"],
    }),
    { name: "demo" }
  ).split("\n");
  assert.deepEqual(report.slice(0, 5), ["下見: demo、6 手（手を行ったのは 5）。Jev は呼んでいない", "画面: 2 種類（/a 4、/b 2）。押せる・入れられる部品は 1 手あたり平均 10.4 個", "覆われた部品は 1 手あたり平均 0.5 個、見えない部品は 1.0 個（どちらも候補から外した）", "", "名前のない部品（画面、役割、HTML の様子、出た手の数）:"]);
  assert.equal(report[5], '  /a button: data-testid="u0"（21 手）');
  assert.equal(report[24], '  /a button: data-testid="u19"（2 手）');
  assert.deepEqual(report.slice(25, 39), ["  ほか 1 種類", "", "押し損ねのわけ: ほかの部品が上に重なっていた 1、そのほか 2", "  tap x", "", "値が欄に合わなかった手: 1（押し損ねには数えない）", "  type y", "", "指せなかった手:", "  tap z", "", "見立て:", "  ○ 画面を 2 種類回れた", report[38]]);
  assert.ok(report[38].startsWith("  △ 名前のない部品が 21 種類ある"));
  const twenty = surveyReport(tally({ unnamed: unnamed.slice(0, 20), unnamedShare: 0.1 }), { name: "demo" });
  assert.ok(!twenty.split("\n").some((line) => line.startsWith("  ほか ")), "20 種類ちょうどなら、残りの行を出さない");
  const plain = surveyReport(tally(), { name: "demo" }).split("\n");
  assert.deepEqual(plain.slice(3, 5), ["", "見立て:"], "数えるものがなければ、見立てだけを続ける");
});

test("surveyTally: 名前のない部品の割合と、指せない手の見本の上限。名前のない部品の呼び名", () => {
  const u = { key: "k", role: "button", hint: null };
  assert.equal(surveyTally([step({ usable: 1, unnamed: [u] })]).unnamedShare, 0.5);
  const misses = [1, 2, 3, 4, 5, 6].map((n) => step({ outcome: "tool-miss", chosen: `tap ${n}` }));
  assert.deepEqual(surveyTally(misses).toolMissSamples, ["tap 1", "tap 2", "tap 3", "tap 4", "tap 5"]);
  assert.equal(label({ role: "button" }), 'button ""');
});
