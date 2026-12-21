// Jev の呼び出しが、失敗を種類ごとに分けるかのテスト。fetch は偽物で、Jev には送らない
import assert from "node:assert/strict";
import { test } from "node:test";
import { JevError, jevClient } from "../src/jev.mjs";

const OPTIONS = { a: "first", b: "second" };
const reply = (status, body) => ({ status, ok: status >= 200 && status < 300, text: async () => (typeof body === "string" ? body : JSON.stringify(body)) });
const choice = (key) => reply(200, { answers: { next: { type: "choice", choice: key, probabilities: { [key]: 0.8 } } }, usage: { input_tokens: 100 } });

// 返す答えを順に並べた偽の fetch。Error を並べると、つながらなかった扱いになる
function client(replies) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push(init);
    const next = replies.shift();
    if (next instanceof Error) throw next;
    return next;
  };
  return { jev: jevClient("test-key", { fetch, sleep: async () => {} }), calls };
}

async function kindOf(promise) {
  try {
    await promise;
  } catch (error) {
    assert.ok(error instanceof JevError, `JevError ではない: ${error}`);
    return error.kind;
  }
  assert.fail("失敗しなかった");
}

test("答えを受け取り、使った数を数える", async () => {
  const { jev, calls } = client([choice("b")]);
  const answer = await jev.choose({ s: 1 }, "pick", OPTIONS);
  assert.equal(answer.choice, "b");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].headers.authorization, "Bearer test-key");
  assert.deepEqual(JSON.parse(calls[0].body).questions.next.criteria, OPTIONS);
  assert.equal(jev.spent().calls, 1);
  assert.equal(jev.spent().inputTokens, 100);
});

test("つながらないとき、混んでいるとき、向こうの誤りは送り直し、続けば unreachable", async () => {
  const recovered = client([new Error("ECONNRESET"), reply(429, "busy"), reply(503, "down"), choice("a")]);
  assert.equal((await recovered.jev.choose({}, "pick", OPTIONS)).choice, "a");
  assert.equal(recovered.calls.length, 4);

  const offline = client(Array.from({ length: 4 }, () => new Error("ENOTFOUND")));
  assert.equal(await kindOf(offline.jev.choose({}, "pick", OPTIONS)), "unreachable");
  assert.equal(offline.calls.length, 4);

  const busy = client(Array.from({ length: 6 }, () => reply(503, "down")));
  assert.equal(await kindOf(busy.jev.choose({}, "pick", OPTIONS)), "unreachable");
  assert.equal(busy.calls.length, 6);
});

test("断られたときは送り直さず rejected", async () => {
  const { jev, calls } = client([reply(401, "bad key"), choice("a")]);
  assert.equal(await kindOf(jev.choose({}, "pick", OPTIONS)), "rejected");
  assert.equal(calls.length, 1);
});

test("断られたときは HTTP の状態を持つ（402 のクレジット切れを見分けるため）", async () => {
  const { jev, calls } = client([reply(402, "no credits"), choice("a")]);
  const error = await jev.choose({}, "pick", OPTIONS).catch((e) => e);
  assert.equal(error.kind, "rejected");
  assert.equal(error.status, 402);
  assert.equal(calls.length, 1);
  assert.equal(new JevError("rejected", "no key").status, undefined);
});

test("答えるのを拒んだら refused、形が違えば invalid。どちらも送り直さない", async () => {
  const refusal = client([reply(200, { answers: { next: { type: "refusal", reason: "no" } } }), choice("a")]);
  assert.equal(await kindOf(refusal.jev.choose({}, "pick", OPTIONS)), "refused");
  assert.equal(refusal.calls.length, 1);
  for (const body of ["not json", { answers: {} }, { answers: { next: { type: "choice", choice: "zzz" } } }]) {
    const bad = client([reply(200, body), choice("a")]);
    assert.equal(await kindOf(bad.jev.choose({}, "pick", OPTIONS)), "invalid");
    assert.equal(bad.calls.length, 1);
  }
});

test("キーがなければ、尋ねる前に rejected", () => {
  assert.throws(() => jevClient(""), (error) => error instanceof JevError && error.kind === "rejected");
});
