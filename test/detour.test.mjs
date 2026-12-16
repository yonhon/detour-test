// 寄り道の選び方（src/detour.mjs の pickDetour）のテスト。ブラウザーは使わず、page.evaluate を偽物にする
import assert from "node:assert/strict";
import { test } from "node:test";
import { actionSpace } from "../src/decide.mjs";
import { pickDetour } from "../src/detour.mjs";
import { newMemo } from "../src/explore.mjs";
import { randomOf } from "../src/random.mjs";
import { parseTree } from "../src/screen.mjs";

// 入力欄にいるかの問いには false、戻る・進むの問いには { back, forward } を返す
const fakePage = (nav = { back: true, forward: false }) => ({ evaluate: async (fn) => (String(fn).includes("navigation") ? nav : false) });
const app = { name: "a", goals: { g1: { values: ["Milk"] } } };

test("random の寄り道は fuzz の選び方: 数の欄には数字か境目の値を打ち、目的の値だけには限らない", async () => {
  const screen = { path: "/", modal: true, ...parseTree('- spinbutton "日数"') };
  const space = actionSpace(screen, ["Milk"]);
  const random = randomOf(7);
  const memo = newMemo();
  const values = [];
  for (let i = 0; i < 200 && values.length < 20; i += 1) {
    const pick = await pickDetour(app, fakePage(), screen, space, null, random, { memo });
    if (pick.kind === "random" && pick.choice.target?.value !== undefined) values.push(pick.choice.target.value);
  }
  assert.ok(values.length >= 20, "random の寄り道で打つ手が出る");
  assert.ok(values.every((value) => /^-?\d+(\.\d+)?$/.test(value)), `数の欄には数だけを打つ: ${values.join(", ")}`);
  assert.ok(values.some((value) => value !== "Milk"));
  assert.ok(values.some((value, i) => i > 0 && value !== values[0]), "値はいろいろ");
});

test("random の寄り道は、戻る・進むも選ぶ（行き先があるときだけ）", async () => {
  const screen = { path: "/", modal: true, ...parseTree('- button "Save"') };
  const space = actionSpace(screen, []);
  const ops = new Set();
  const random = randomOf(3);
  for (let i = 0; i < 600; i += 1) {
    const pick = await pickDetour(app, fakePage({ back: true, forward: true }), screen, space, null, random);
    if (pick.kind === "random") ops.add(pick.choice.op);
  }
  assert.ok(ops.has("back") && ops.has("forward") && ops.has("tap"), [...ops].join(","));
  const none = new Set();
  for (let i = 0; i < 600; i += 1) {
    const pick = await pickDetour(app, fakePage({ back: false, forward: false }), screen, space, null, random);
    if (pick.kind === "random") none.add(pick.choice.op);
  }
  assert.ok(!none.has("back") && !none.has("forward"), [...none].join(","));
});
