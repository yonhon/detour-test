// アプリの部品の決まり（src/app.mjs）のテスト。部品は手で書いたもの（ブラウザーは使わない）
import assert from "node:assert/strict";
import { test } from "node:test";
import { appInfo, capabilityNote, checkApp, goalIdsOf, hasData, hasUndo, openFor, snapshotOf, versionChangedNote, versionWatch } from "../src/app.mjs";
import { appMismatch } from "../src/replay.mjs";

const goal = { text: "Do it", values: [], reached: async () => false };
const base = { name: "demo", description: "A demo app.", goals: { g1: goal, g2: goal }, fresh: async () => ({}), ready: async () => {} };

test("checkApp は、要る部品がそろっていれば通す", () => {
  assert.equal(checkApp(base), base);
  assert.equal(checkApp({ ...base, snapshot: async () => ({}), undo: { undo: "Control+z", redo: "Control+y" }, version: () => "1" }).name, "demo");
});

test("checkApp は、足りない部品と形の違う部品をまとめて言う", () => {
  assert.throws(() => checkApp(null), /アプリの部品がありません/);
  assert.throws(() => checkApp({ name: "x" }), /description がない.*goals がない.*fresh がない.*ready がない/);
  assert.throws(() => checkApp({ ...base, snapshot: "yes" }), /snapshot の形が違う/);
  assert.throws(() => checkApp({ ...base, undo: { undo: "Control+z" } }), /undo は \{ undo: キー, redo: キー \}/);
  assert.throws(() => checkApp({ ...base, goals: {} }), /goals が空/);
  assert.throws(() => checkApp({ ...base, goals: { g1: { text: "x" } } }), /goals\.g1 に text（文）か reached\(page\)（判定）がない/);
  assert.throws(() => checkApp({ ...base, goals: { g1: { ...goal, values: {} } } }), /goals\.g1 の values は文字の並び/);
  assert.throws(() => checkApp({ ...base, goals: { g1: { ...goal, values: [50] } } }), /goals\.g1 の values は文字の並び/);
  assert.doesNotThrow(() => checkApp({ ...base, goals: { g1: { ...goal, values: ["50"] } } }));
  assert.throws(() => checkApp({ ...base, goals: { g1: { ...goal, start: "today" } } }), /goals\.g1 の start は関数/);
  assert.doesNotThrow(() => checkApp({ ...base, goals: { g1: { ...goal, start: async () => {} } } }));
  assert.throws(() => checkApp({ ...base, failureText: "保存できませんでした" }), /failureText は正規表現/);
  assert.doesNotThrow(() => checkApp({ ...base, failureText: /保存できませんでした/ }));
});

test("openFor は、fresh のあとに目的の start を流す。start が失敗したら文脈を閉じて投げる", async () => {
  const calls = [];
  const opened = { page: "p", context: { close: async () => calls.push("close") } };
  const app = { ...base, fresh: async () => (calls.push("fresh"), opened), ready: async (page, options) => calls.push(`ready ${page} ${options.soft}`) };
  assert.equal(await openFor(app, null, goal), opened);
  assert.deepEqual(calls.splice(0), ["fresh"]);
  await openFor(app, null, { ...goal, start: async (page) => calls.push(`start ${page}`) });
  assert.deepEqual(calls.splice(0), ["fresh", "start p", "ready p true"]);
  await assert.rejects(openFor(app, null, { ...goal, start: async () => { throw new Error("no tab"); } }), /始めの場所へ移れません（start）: no tab/);
  assert.deepEqual(calls, ["fresh", "close"]);
});

test("データの写しと元に戻すキーは、なくてもよい。元に戻すの確かめは両方そろったときだけ", async () => {
  assert.equal(hasData(base), false);
  assert.equal(hasUndo({ ...base, undo: { undo: "a", redo: "b" } }), false);
  const full = { ...base, snapshot: async () => ({ t: [] }), undo: { undo: "a", redo: "b" } };
  assert.equal(hasData(full), true);
  assert.equal(hasUndo(full), true);
  assert.equal(await snapshotOf(base, {}), null);
  assert.deepEqual(await snapshotOf(full, {}), { t: [] });
  assert.match(capabilityNote(base), /データの写し（snapshot）がない/);
  assert.match(capabilityNote({ ...base, snapshot: async () => ({}) }), /元に戻すキー（undo）がない/);
  assert.equal(capabilityNote(full), null);
});

test("appInfo は、名前・版・できる確かめを記録の形にする。版を読めなくても止まらない", async () => {
  assert.deepEqual(await appInfo({ ...base, version: () => "abc" }), { name: "demo", version: "abc", data: false, undo: false });
  assert.deepEqual(await appInfo(base), { name: "demo", version: null, data: false, undo: false });
  const broken = await appInfo({ ...base, version: () => { throw new Error("no git"); } });
  assert.equal(broken.version, "（版を読めない: no git）");
});

test("goalIdsOf は、--goals の順に並べ、知らない目的なら投げる", () => {
  assert.deepEqual(goalIdsOf(base), ["g1", "g2"]);
  assert.deepEqual(goalIdsOf(base, "g2,g1"), ["g2", "g1"]);
  assert.throws(() => goalIdsOf(base, "g1,g9"), /知らない目的です: g9/);
});

test("再生は、別のアプリの記録を飛ばし、版の違いを知らせる。アプリの情報がない前の記録はそのまま", () => {
  const info = { name: "actual", version: "5c5dc04" };
  assert.match(appMismatch({ app: { name: "other" } }, info).skip, /別のアプリ（other）/);
  assert.match(appMismatch({ app: { name: "actual", version: "1111111" } }, info).warn, /版が記録（1111111）と違う（いま 5c5dc04）/);
  assert.equal(appMismatch({ app: { name: "actual", version: "5c5dc04" } }, info), null);
  assert.equal(appMismatch({}, info), null);
});

test("versionWatch は、読み直した版が前と違うときだけ、前と後を返す。version がなければいつも null", async () => {
  const versions = ["a", "a", "b", "b", "c"];
  const app = { name: "x", version: () => versions.shift() };
  const watch = versionWatch(app, (await appInfo(app)).version);
  assert.equal(await watch(), null);
  assert.deepEqual(await watch(), { before: "a", after: "b" });
  assert.equal(await watch(), null);
  assert.deepEqual(await watch(), { before: "b", after: "c" });
  const none = versionWatch({ name: "y" }, null);
  assert.equal(await none(), null);
});

test("versionWatch は、版を読めなくなったら、その訳との違いとして知らせる", async () => {
  let fail = false;
  const app = { name: "x", version: () => (fail ? Promise.reject(new Error("git が見つからない")) : "a") };
  const watch = versionWatch(app, "a");
  fail = true;
  const change = await watch();
  assert.equal(change.before, "a");
  assert.match(change.after, /git が見つからない/);
});

test("versionChangedNote は、印のある回だけを並べる。なければ null", () => {
  const runs = [{ goal: "g1", run: 1 }, { goal: "g2", run: 1, versionChanged: { before: "a", after: "b" } }, { goal: "g1", run: 2, versionChanged: { before: "b", after: "c" } }];
  const note = versionChangedNote(runs, (r) => `${r.goal}#${r.run}`);
  assert.match(note, /g2#1、g1#2/);
  assert.doesNotMatch(note, /g1#1/);
  assert.equal(versionChangedNote([{ goal: "g1", run: 1 }], (r) => r.goal), null);
});
