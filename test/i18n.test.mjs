// 出力の言語（src/i18n.mjs）と、言語ごとの文の一覧（src/messages/）のテスト
import assert from "node:assert/strict";
import { test } from "node:test";
import { LANGS, lang, resolveLang, setLang, t, takeLang } from "../src/i18n.mjs";
import { closeCalls, summaryLine, tally } from "../src/report.mjs";
import { surveyReport, surveyTally } from "../src/survey.mjs";
import { changeText } from "../src/timing.mjs";

const JAPANESE = /[぀-ヿ一-鿿　-〿＀-￯]/;

// 言語を変えて fn を流し、もとの言語に戻す
function inLang(code, fn) {
  const was = lang();
  setLang(code);
  try {
    return fn();
  } finally {
    setLang(was);
  }
}

test("en と ja の一覧は、同じ名前を、同じ形（文字列か関数か）で持つ", () => {
  const enKeys = Object.keys(LANGS.en).sort();
  const jaKeys = Object.keys(LANGS.ja).sort();
  assert.deepEqual(enKeys.filter((k) => !jaKeys.includes(k)), [], "en にだけある");
  assert.deepEqual(jaKeys.filter((k) => !enKeys.includes(k)), [], "ja にだけある");
  for (const key of enKeys) {
    assert.equal(typeof LANGS.en[key], typeof LANGS.ja[key], key);
  }
});

// 表の印の「・」（満たしていない。src/judge-check.mjs）は、どちらの言語でも使う
test("en の一覧の文に日本語の文字がない", () => {
  for (const [key, entry] of Object.entries(LANGS.en)) {
    assert.doesNotMatch(String(entry).replaceAll("・", ""), JAPANESE, key);
  }
});

test("言語は --lang、DETOUR_LANG、OS の言語の順で決まる", () => {
  assert.equal(resolveLang({ arg: "en", env: { DETOUR_LANG: "ja" }, locale: "ja-JP" }), "en");
  assert.equal(resolveLang({ env: { DETOUR_LANG: "en" }, locale: "ja-JP" }), "en");
  assert.equal(resolveLang({ env: {}, locale: "ja-JP" }), "ja");
  assert.equal(resolveLang({ env: {}, locale: "en-US" }), "en");
  assert.equal(resolveLang({ env: {}, locale: "de-DE" }), "en");
  assert.equal(resolveLang({ env: { DETOUR_LANG: "" }, locale: "ja" }), "ja");
  assert.throws(() => resolveLang({ arg: "fr", env: {} }), /--lang: en or ja/);
  assert.throws(() => resolveLang({ env: { DETOUR_LANG: "de" } }), /DETOUR_LANG: en or ja/);
});

test("takeLang は --lang とその値を取り出し、ほかの引数を残す", () => {
  assert.deepEqual(takeLang(["scenario", "--lang", "en", "--app", "x"]), { lang: "en", rest: ["scenario", "--app", "x"] });
  assert.deepEqual(takeLang(["scenario", "--app", "x"]), { lang: undefined, rest: ["scenario", "--app", "x"] });
  assert.throws(() => takeLang(["scenario", "--lang"]), /--lang needs en or ja/);
  assert.throws(() => takeLang(["scenario", "--lang", "--app", "x"]), /--lang needs en or ja/);
});

test("ない名前は止める", () => {
  assert.throws(() => t("no.such.key"), /no message: no\.such\.key/);
});

test("英語にすると、報告の言葉に日本語が出ない", () => {
  const run = {
    driver: "jev",
    goal: "g1",
    run: 1,
    result: "reached",
    steps: [
      { step: 1, actions: 4, changed: true, outcome: "ok", asked: [{ question: "operation", choice: "tap", top: [{ key: "tap", p: 0.5 }, { key: "type", p: 0.45 }] }] },
      { step: 2, actions: 6, changed: false, outcome: "none", asked: [] },
    ],
    findings: [],
  };
  const steps = [
    { path: "/a", shape: "s1", usable: 3, present: ['button "OK"'], covered: [], invisible: 0, unnamed: [{ key: "k", role: "button", hint: { icon: "x", near: "Food 1" } }], op: "tap", outcome: "failed: Timeout / - <div> intercepts pointer events", chosen: 'tap button "OK"' },
    { path: "/a", shape: "s1", usable: 3, present: ['button "OK"'], covered: [], invisible: 0, unnamed: [], op: "type", outcome: 'failed: "Milk" is not one of the options (All, Fridge)', chosen: "type" },
  ];
  const texts = inLang("en", () => [
    summaryLine(run),
    tally([run, { ...run, run: 2, result: "jev:timeout" }]),
    closeCalls([run]),
    surveyReport(surveyTally(steps), { name: "app", version: "1" }),
    changeText({ stock: { added: [{}], removed: [] } }),
    changeText(null),
  ]);
  for (const text of texts) {
    assert.doesNotMatch(text, JAPANESE, text);
  }
  assert.match(texts[3], /Why actions failed: another element was on top of it 1/);
  assert.match(texts[3], /Actions whose value did not fit the field: 1/);
});
