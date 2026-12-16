// 下見のまとめ（src/survey.mjs）のテスト。手ごとの見たものは手で書いたもの
import assert from "node:assert/strict";
import { test } from "node:test";
import { failReason, hintLine, hintText, label, surveyReport, surveyTally, surveyVerdicts, unnamedKey, unnamedOf } from "../src/survey.mjs";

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
