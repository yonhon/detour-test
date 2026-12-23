// 手のあとに始まった通信を数え、画面が落ち着いたとみる前に返事を待てるようにする（src/screen.mjs の settle、screenAfter）。
// 画面が変わらないことだけで落ち着いたとみると、返事を待つ間に何も出さない遅いアプリで、返事が届く前の画面で次の手を選ぶ。
// 数えるのは trackRequests を呼んだページだけ（src/run-trial.mjs、src/run-replay.mjs、src/places.mjs）。広く探す（fuzz）と
// 返事の時期の確かめ（replay --late）は、返事の前に次の手を行うことを試すので、数えない。
// 数えるのは、画面を変えうる種類の通信だけ（画像、フォント、EventSource などは待たない）
const COUNTED = new Set(["document", "script", "xhr", "fetch"]);
// 待ち切れた通信（定期の問い合わせ、つなぎっぱなしの返事）は、同じ宛先でこの回数に届いたら、そのページではもう待たない
const GIVE_UP = 2;
// 通信が終わってから、返事が画面に出るまでの間とみるミリ秒（src/act.mjs の track の idle と同じ）
const AFTER_END = 300;

// 返事の頭が届いてから、中身の終わりを待つミリ秒。no-store の返事の中身をアプリが読まない
// （成否だけを見る保存など）と、終わりの知らせ（requestfinished）が来ない。2026-12-23、field_plan の読み直しで、boot.js の先読みを上限の 8 秒まで待った
const BODY_WAIT = 1000;

const trackers = new WeakMap();

// 同じ宛先か。問い合わせの引数は見ず、パスの中の数字は伏せる
const keyOf = (request) => {
  const url = new URL(request.url());
  return `${request.method()} ${url.origin}${url.pathname.replace(/\d+/g, "#")}`;
};

export function trackRequests(page) {
  if (trackers.has(page)) {
    return;
  }
  // open: 続いている通信 → { key: 宛先, answeredAt: 返事の頭が届いた時刻（まだなら undefined） }。
  // ended: 宛先 → 最後に終わった時刻。late: 宛先 → 待ち切れた回数
  const tracker = { open: new Map(), ended: new Map(), late: new Map() };
  trackers.set(page, tracker);
  page.on("request", (request) => {
    if (!COUNTED.has(request.resourceType())) return;
    const key = keyOf(request);
    if ((tracker.late.get(key) ?? 0) < GIVE_UP) tracker.open.set(request, { key });
  });
  const end = (request) => {
    const entry = tracker.open.get(request);
    if (!entry) return;
    tracker.open.delete(request);
    tracker.ended.set(entry.key, Date.now());
  };
  page.on("requestfinished", end);
  page.on("requestfailed", end);
  page.on("response", (response) => {
    const entry = tracker.open.get(response.request());
    if (entry) entry.answeredAt = Date.now();
  });
}

export const isTracked = (page) => trackers.has(page);

// 手を行う直前に呼ぶ（src/act.mjs の perform）。前の手から続いている通信は、もう待たない
export function startAction(page) {
  const tracker = trackers.get(page);
  tracker?.open.clear();
  tracker?.ended.clear();
}

// 続いている通信があれば Infinity、なければ最後に終わった時刻（通信がないか、数えていないページなら 0）
export function lastRequestAt(page) {
  const tracker = trackers.get(page);
  if (!tracker) return 0;
  for (const [request, { key, answeredAt }] of tracker.open) {
    if (answeredAt === undefined || Date.now() - answeredAt < BODY_WAIT) continue;
    tracker.open.delete(request);
    tracker.ended.set(key, Math.max(answeredAt, tracker.ended.get(key) ?? 0));
  }
  return tracker.open.size ? Infinity : Math.max(0, ...tracker.ended.values());
}

// 通信が終わり、返事が画面に出るだけの間がたったか。数えていないページでは分からないので false
export const requestsIdle = (page) => isTracked(page) && Date.now() - lastRequestAt(page) >= AFTER_END;

// 待ち切れた。続いている通信と、since よりあとに終わった通信（定期の問い合わせ）の宛先を覚える
export function gaveUp(page, since) {
  const tracker = trackers.get(page);
  if (!tracker) return;
  const keys = new Set([...[...tracker.open.values()].map(({ key }) => key), ...[...tracker.ended].filter(([, at]) => at > since).map(([key]) => key)]);
  for (const key of keys) tracker.late.set(key, (tracker.late.get(key) ?? 0) + 1);
}
