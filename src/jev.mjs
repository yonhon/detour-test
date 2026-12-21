// Jev（TypeSafe）に、候補の中から 1 つを選ばせ、候補ごとの確率を受け取る小さな部品。field_plan の tests/random/jev.mjs から写した。
// npm の部品は使わず、fetch で https://api.typesafe.ai/v1/systemone を呼ぶ（jev-lint 0.10.0 の dist/jev.js と同じ形）。
// キーは環境変数 TYPESAFE_API_KEY から読む。キーを出力や記録に書かない。送る画面の中身は選ばない（README.ja.md の「送るもの」）。
//
// 失敗は JevError の kind で分ける（e2e-inc/e2e の @e2e-dev/decision に倣った）。Jev の都合で止まった回を、UI の迷いに数えないため。
// - unreachable: つながらない、混んでいる（429）、向こうの誤り（5xx）。送り直しても続いたとき
// - rejected: 頼みを断られた（401 のキーの誤り、400 の頼みの形の誤り、402 のクレジット切れなど）。送り直さない。
//   status に HTTP の状態を持たせる（402 なら、止まった訳と続け方を知らせる。src/run-trial.mjs）
// - refused: 問いに答えるのを拒んだ（答えの type が refusal）
// - invalid: 答えの形が違う（JSON でない、choice でない、候補にない）。送り直さない（同じ問いには同じ誤りが返りやすい）
import { t } from "./i18n.mjs";
const URL = "https://api.typesafe.ai/v1/systemone";
// 長く使える LTS（LTSafe）のモデルに固定する（docs/decisions.md）。別名（jev-latest など）は指す先が動くので使わない
const MODEL = "jev-1.16.0";
const USD_PER_MTOK = 0.042; // 入力トークンの通常の値段（docs.typesafe.ai/models）。出力は無料なので数えない。2026 年末までの半額は見込みに入れない
const NETWORK_TRIES = 4;
const BUSY_TRIES = 6;

export class JevError extends Error {
  constructor(kind, message, status) {
    super(message);
    this.name = "JevError";
    this.kind = kind;
    if (status !== undefined) {
      this.status = status;
    }
  }
}

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// options.fetch と options.sleep は、テストで差し替えるため
export function jevClient(apiKey = process.env.TYPESAFE_API_KEY, { fetch: send = fetch, sleep = defaultSleep } = {}) {
  if (!apiKey) {
    throw new JevError("rejected", t("jev.noKey"));
  }
  // ms は、送り直しと、その前の待ちも含めた、1 つの問いに答えが返るまでの時間の合計
  const spent = { calls: 0, inputTokens: 0, ms: 0 };
  // state は画面の要約、task は問い、options は { キー: 候補の文 }。返すのは { choice, confidence, probabilities }
  async function choose(state, task, options) {
    const body = JSON.stringify({ model: MODEL, state, questions: { next: { type: "choice", instructions: { task }, criteria: options } } });
    const started = Date.now();
    let networkFails = 0;
    let busy = 0;
    for (;;) {
      let response;
      try {
        response = await send(URL, {
          method: "POST",
          headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
          body,
          signal: AbortSignal.timeout(60000),
        });
      } catch (error) {
        networkFails += 1;
        if (networkFails >= NETWORK_TRIES) {
          throw new JevError("unreachable", t("jev.unreachable", { count: networkFails, reason: error.message }));
        }
        await sleep(500 * 2 ** (networkFails - 1));
        continue;
      }
      const text = await response.text();
      if (response.status === 429 || response.status >= 500) {
        busy += 1;
        if (busy >= BUSY_TRIES) {
          throw new JevError("unreachable", t("jev.busy", { status: response.status, count: busy }));
        }
        await sleep(300 * 1.5 ** (busy - 1));
        continue;
      }
      if (!response.ok) {
        throw new JevError("rejected", t("jev.rejected", { status: response.status, text: text.slice(0, 200) }), response.status);
      }
      let parsed;
      try {
        parsed = JSON.parse(text);
      } catch {
        throw new JevError("invalid", t("jev.notJson", { text: text.slice(0, 200) }));
      }
      const answer = parsed.answers?.next;
      if (answer?.type === "refusal") {
        throw new JevError("refused", t("jev.refused", { answer: JSON.stringify(answer).slice(0, 200) }));
      }
      if (answer?.type !== "choice" || !(answer.choice in options)) {
        throw new JevError("invalid", t("jev.badShape", { text: text.slice(0, 200) }));
      }
      spent.calls += 1;
      spent.inputTokens += parsed.usage?.input_tokens ?? 0;
      spent.ms += Date.now() - started;
      return { choice: answer.choice, confidence: answer.confidence ?? null, probabilities: answer.probabilities ?? {} };
    }
  }
  return {
    choose,
    spent: () => ({ ...spent, usd: (spent.inputTokens / 1_000_000) * USD_PER_MTOK }),
  };
}
