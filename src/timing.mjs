// 返事の時期の確かめ（src/run-timing.mjs）の部品。返事を止める仕組みと、画面を読まない決め事（どの手で試すか、
// 結果の分け方、言葉）。README.md の「返事の時期を確かめる」。
//
// 返事を止める: アプリと同じ出どころへの xhr・fetch の問い合わせを、道具がサーバーへ送って返事を受け取り、ブラウザーには
// 渡さずに預かる（route.fetch のあと、release で route.fulfill）。サーバーは問い合わせを届いた順に受け取るので、遅れるのは
// 返事がブラウザーに届く時期だけ（遅い回線の帰り道と同じ）。画面やスクリプトの読み込み（document、script など）は止めない。
// ブラウザーの中で処理するアプリ（Actual は家計簿の中身を Web Worker で扱う）は、止める問い合わせがほとんどない。

export const FORMS = ["late-response", "reversed", "double-action", "navigate-away"];

export const FORM_NAMES = {
  "late-response": "返事を入力のあとに渡す",
  reversed: "返事の順番を入れ替える",
  "double-action": "待つ間にもう一度押す",
  "navigate-away": "待つ間に画面を移る",
};

const HELD_TYPES = new Set(["xhr", "fetch"]);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const sameOrigin = (url, origin) => {
  try {
    return origin !== null && new URL(url).origin === origin;
  } catch {
    return false;
  }
};

// ページに返事を止める仕組みを付ける。付けただけでは何も止めない（start で止め始める）。
// 返事を止めない回（対照）にも付ける（Playwright は route を付けるとブラウザーのキャッシュを使わなくなるので、条件をそろえる）
export async function installHold(page) {
  let active = false;
  let origin = null;
  let held = [];
  let lastAt = 0;
  await page.route("**/*", async (route) => {
    const request = route.request();
    if (!active || !HELD_TYPES.has(request.resourceType()) || !sameOrigin(request.url(), origin)) {
      await route.fallback();
      return;
    }
    const entry = { method: request.method(), url: request.url() };
    entry.ready = route.fetch().then(
      (response) => {
        entry.response = response;
      },
      (error) => {
        entry.error = error.message.split("\n")[0];
      },
    );
    entry.deliver = async () => {
      await entry.ready;
      try {
        if (entry.response) {
          await route.fulfill({ response: entry.response });
        } else {
          await route.abort();
        }
      } catch {
        // ページが移って、問い合わせがもう待たれていない
        entry.lost = true;
      }
    };
    held.push(entry);
    lastAt = Date.now();
  });
  return {
    // 止め始める。出どころは、いまのページのもの
    start() {
      origin = new URL(page.url()).origin;
      active = true;
    },
    // 新しい問い合わせは止めない（預かっている返事は持ったまま）
    pause() {
      active = false;
    },
    get active() {
      return active;
    },
    count: () => held.length,
    // 預かった問い合わせが ms のあいだ増えなくなるまで待つ（timeout で打ち切る）
    async quiet(ms = 500, timeout = 3000) {
      const begun = Date.now();
      while (Date.now() - begun < timeout && Date.now() - Math.max(lastAt, begun) < ms) {
        await sleep(50);
      }
    },
    // 止めるのをやめ、預かった返事を渡す。reverse なら新しいものから。gap は 1 つ渡すごとの間（アプリが 1 つずつ処理するため）。
    // 返すのは渡した問い合わせの並び（method と url と、渡せなかったか）
    async release({ reverse = false, gap = 0 } = {}) {
      active = false;
      const list = held;
      held = [];
      for (const entry of reverse ? [...list].reverse() : list) {
        await entry.deliver();
        if (gap) {
          await sleep(gap);
        }
      }
      return list.map(({ method, url, lost, error }) => ({ method, url, ...(lost ? { lost } : {}), ...(error ? { error } : {}) }));
    },
  };
}

// アプリと同じ出どころへの xhr・fetch の問い合わせを数える（対照の回で、手ごとにどれだけ問い合わせたかを知るため）
export function countRequests(page) {
  let n = 0;
  let origin = null;
  page.on("request", (request) => {
    if (HELD_TYPES.has(request.resourceType()) && sameOrigin(request.url(), origin)) {
      n += 1;
    }
  });
  return {
    reset() {
      origin = new URL(page.url()).origin;
      n = 0;
    },
    get: () => n,
  };
}

// データの写しの、表ごとの行の数
export function rowCounts(snapshot) {
  if (!snapshot) {
    return null;
  }
  return Object.fromEntries(Object.entries(snapshot).map(([table, rows]) => [table, Array.isArray(rows) ? rows.length : 0]));
}

// 手の前後の行の数の違い（増えた・減った表だけ）。写しがなければ null。行の中身が変わっただけなら {}（数は同じ）。
// 中身の変わり方（日時、ID）は回ごとに違うので、数だけで比べる
export function deltaOf(before, after) {
  const a = rowCounts(before);
  const b = rowCounts(after);
  if (!a || !b) {
    return null;
  }
  const out = {};
  for (const table of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const d = (b[table] ?? 0) - (a[table] ?? 0);
    if (d !== 0) {
      out[table] = d;
    }
  }
  return out;
}

export const sameDelta = (a, b) => a !== null && b !== null && JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());

// データを書いた手か（行の数が変わった）
const wrote = (delta) => delta !== null && Object.keys(delta).length > 0;

const TYPING = new Set(["type", "submit"]);
const PRESSING = new Set(["tap", "submit", "enter"]);

// 対照の 2 回（a、b。手ごとの { op, xhr, delta, shape }）から、どの手で試すかを決める。
//   stableShape: 2 回で手のあとの画面の形が同じだった手（画面を比べるのはこの手だけ）
//   late:        [{ from, to }]。to は打つ手、from はその前の 3 手のうち、問い合わせた最も近い手。from から to まで返事を止める。
//                前の窓と重ならないように前から順に取る（窓の中には、打つ手はない）
//   reversed:    打つ手で、2 回とも問い合わせが 2 つ以上あった手
//   writes:      押す手（tap、submit、enter）で、2 回とも同じだけ行の数を変えた手
export function planProbes(a, b, { back = 3 } = {}) {
  const n = Math.min(a.length, b.length);
  const stableShape = [];
  const late = [];
  const reversed = [];
  const writes = [];
  let free = 0;
  for (let i = 0; i < n; i += 1) {
    if (a[i].shape === b[i].shape) {
      stableShape.push(i);
    }
    if (TYPING.has(a[i].op) && a[i].xhr >= 2 && b[i].xhr >= 2) {
      reversed.push(i);
    }
    if (PRESSING.has(a[i].op) && wrote(a[i].delta) && sameDelta(a[i].delta, b[i].delta)) {
      writes.push(i);
    }
    if (!TYPING.has(a[i].op)) {
      continue;
    }
    for (let k = i - 1; k >= Math.max(free, i - back); k -= 1) {
      if (TYPING.has(a[k].op) && k !== i - 1) {
        break;
      }
      if (a[k].xhr > 0 && b[k].xhr > 0) {
        late.push({ from: k, to: i });
        free = i + 1;
        break;
      }
    }
  }
  return { stableShape, late, reversed, writes };
}

// 入れた値が書き換わったときの分け方。欄が作り直されたら input-recreated、返事を渡したあとに新しい知らせ（読み上げの通知）が
// 出たら input-changed-notified、どちらでもなければ input-changed（黙った上書き）
export function inputChangeKind({ connected, before = [], after = [] }) {
  if (!connected) {
    return "input-recreated";
  }
  return after.some((status) => !before.includes(status)) ? "input-changed-notified" : "input-changed";
}

// 対照の回に出なかった指摘だけを残す（種類と文で比べる。対照にも出る例外やエラーは、時期のせいではない）
export function newFindings(found, controls) {
  const seen = new Set(controls.flatMap((c) => c.findings ?? []).map((f) => `${f.kind}\n${f.detail}`));
  return found.filter((f) => !seen.has(`${f.kind}\n${f.detail}`));
}

const deltaText = (delta) => (delta === null ? "写しなし" : Object.keys(delta).length ? Object.entries(delta).map(([t, d]) => `${t} ${d > 0 ? "+" : ""}${d}`).join("、") : "変わらない");

// 待つ間にもう一度押した手、画面を移った手のデータの比べ。control は対照の行の数の違い、probe は試した回のもの
export function writeFinding(form, control, probe, label) {
  if (control === null || probe === null || sameDelta(control, probe)) {
    return null;
  }
  if (form === "double-action") {
    const more = Object.entries(probe).some(([table, d]) => Math.abs(d) > Math.abs(control[table] ?? 0));
    return more ? { kind: "double-action", detail: `待つ間にもう一度押すと、データの変わり方が 1 回のときより多い（${label}）: 1 回 ${deltaText(control)}、2 回 ${deltaText(probe)}` } : null;
  }
  // 何も書かれなかったのは、移ったことで保存が取り消された形（Grocy の Consume の OK は、品目を読み直してから保存を送る。
  // 読み直しの返事の前に移ると、保存は送られない）。データは半端にならないので、記録だけにする
  if (Object.keys(probe).length === 0) {
    return { kind: "write-lost", detail: `待つ間に画面を移ると、何も保存されなかった（${label}）: 移らない ${deltaText(control)}、移る 変わらない。保存を送る前に、ほかの返事を待つ作りかもしれない` };
  }
  return { kind: "write-mismatch", detail: `待つ間に画面を移ると、データの変わり方が移らないときと違う（${label}）: 移らない ${deltaText(control)}、移る ${deltaText(probe)}` };
}

export { deltaText };
