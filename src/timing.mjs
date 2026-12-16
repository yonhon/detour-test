// 返事の時期の確かめ（src/run-timing.mjs）の部品。返事を止める仕組みと、画面を読まない決め事（どの手で試すか、
// 結果の分け方、言葉）。README.ja.md の「返事の時期を確かめる」。
//
// 返事を止める: アプリと同じ出どころへの xhr・fetch の問い合わせを、道具がサーバーへ送って返事を受け取り、ブラウザーには
// 渡さずに預かる（route.fetch のあと、release で route.fulfill）。サーバーは問い合わせを届いた順に受け取るので、遅れるのは
// 返事がブラウザーに届く時期だけ（遅い回線の帰り道と同じ）。画面やスクリプトの読み込み（document、script など）は止めない。
// ブラウザーの中で処理するアプリ（Actual は家計簿の中身を Web Worker で扱う）は、止める問い合わせがほとんどない。
import { t as msg } from "./i18n.mjs";

export const FORMS = ["late-response", "reversed", "double-action", "navigate-away", "lagged"];

export const formName = (form) => msg(`timing.form.${form}`);

const HELD_TYPES = new Set(["xhr", "fetch"]);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// 画面の出どころか、アプリの API の出どころ（app.mjs の apiOrigins）か
const sameOrigin = (url, origin, extra = []) => {
  try {
    const at = new URL(url).origin;
    return origin !== null && (at === origin || extra.includes(at));
  } catch {
    return false;
  }
};

// ページに返事を止める仕組みを付ける。付けただけでは何も止めない（start で止め始める）。
// 返事を止めない回（対照）にも付ける（Playwright は route を付けるとブラウザーのキャッシュを使わなくなるので、条件をそろえる）
export async function installHold(page, extra = []) {
  let active = false;
  let origin = null;
  let held = [];
  let lastAt = 0;
  await page.route("**/*", async (route) => {
    const request = route.request();
    if (!active || !HELD_TYPES.has(request.resourceType()) || !sameOrigin(request.url(), origin, extra)) {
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
    // 預かった返事を、渡さずに取り出す（止めるのは続ける）。渡すのは、取り出した側が entry.deliver を呼んで行う
    detach() {
      const list = held;
      held = [];
      return list;
    },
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
export function countRequests(page, extra = []) {
  let n = 0;
  let origin = null;
  page.on("request", (request) => {
    if (HELD_TYPES.has(request.resourceType()) && sameOrigin(request.url(), origin, extra)) {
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

// 行を、欄の順によらない文にする（同じ中身の行は同じ文）
const canon = (value) =>
  JSON.stringify(value ?? null, (key, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([p], [q]) => (p < q ? -1 : p > q ? 1 : 0))) : x));
const rowsOf = (rows) => (Array.isArray(rows) ? rows : []);
const fieldsOf = (row) => (row && typeof row === "object" && !Array.isArray(row) ? row : { "": row });

// 手の前後で、表ごとに足された行と消えた行（{ 表: { added, removed } }。変わらない表は入れない）。中身が書き換わった行は、
// 前の中身が removed に、あとの中身が added に出る。行を ID で突き合わせないので、ID の付け方によらない。写しがなければ null
export function changeOf(before, after) {
  if (!before || !after) {
    return null;
  }
  const out = {};
  for (const table of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const left = new Map();
    for (const row of rowsOf(before[table])) {
      const key = canon(row);
      left.set(key, [...(left.get(key) ?? []), row]);
    }
    const added = [];
    for (const row of rowsOf(after[table])) {
      const same = left.get(canon(row));
      if (same?.length) {
        same.pop();
      } else {
        added.push(row);
      }
    }
    const removed = [...left.values()].flat();
    if (added.length || removed.length) {
      out[table] = { added, removed };
    }
  }
  return out;
}

const SIDES = ["added", "removed"];
const touched = (change) => change !== null && change !== undefined && Object.keys(change).length > 0;

// 変わった行の数が、表ごと・足された／消えたごとに同じか
const sameShape = (a, b) => {
  if (!a || !b) {
    return false;
  }
  const tables = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...tables].every((table) => SIDES.every((side) => (a[table]?.[side]?.length ?? 0) === (b[table]?.[side]?.length ?? 0)));
};

// 日時（時と分のあるもの）の値。2 回の対照がたまたま同じ分に流れて同じ値になっても、比べる欄にしない
const TIME = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/;

// ある欄の値を、行の並びによらずに並べた文
const valuesOf = (rows, key) => canon(rows.map((row) => canon(fieldsOf(row)[key])).sort());

// 対照の 2 回で同じだった欄（{ 表: { added: [欄], removed: [欄] } }）。中身を比べるのは、この欄だけ。
// ID や日時のように回ごとに変わる欄は、2 回で値が違うので外れる。変わった行の数が 2 回で違う表は、欄なし（比べない）
export function stableKeys(a, b) {
  if (!a || !b) {
    return null;
  }
  const out = {};
  for (const table of new Set([...Object.keys(a), ...Object.keys(b)])) {
    out[table] = {};
    for (const side of SIDES) {
      const x = a[table]?.[side] ?? [];
      const y = b[table]?.[side] ?? [];
      if (x.length !== y.length) {
        out[table][side] = [];
        continue;
      }
      const keys = new Set([...x, ...y].flatMap((row) => Object.keys(fieldsOf(row))));
      out[table][side] = [...keys]
        .filter((key) => valuesOf(x, key) === valuesOf(y, key) && ![...x, ...y].some((row) => TIME.test(String(fieldsOf(row)[key] ?? ""))))
        .sort();
    }
  }
  return out;
}

const shortValue = (value) => {
  const text = canon(value);
  return text.length > 60 ? `${text.slice(0, 60)}…` : text;
};

// 比べる欄で、対照と試した回の中身が違えば、その言葉（最初の 1 か所）。同じなら null。変わった行の数が違うときは比べない
export function contentDiff(control, probe, stable) {
  if (!control || !probe || !stable) {
    return null;
  }
  for (const [table, sides] of Object.entries(stable)) {
    for (const side of SIDES) {
      const keys = sides[side] ?? [];
      const x = control[table]?.[side] ?? [];
      const y = probe[table]?.[side] ?? [];
      if (!keys.length || x.length !== y.length) {
        continue;
      }
      const where = msg(side === "added" ? "timing.where.added" : "timing.where.removed", { table });
      for (const key of keys) {
        if (valuesOf(x, key) !== valuesOf(y, key)) {
          const pick = (rows) => rows.map((row) => shortValue(fieldsOf(row)[key])).join(msg("common.listSep"));
          return msg("timing.diff.value", { where, key, control: pick(x), probe: pick(y) });
        }
      }
      const project = (rows) => canon(rows.map((row) => canon(Object.fromEntries(keys.map((key) => [key, fieldsOf(row)[key] ?? null])))).sort());
      if (project(x) !== project(y)) {
        return msg("timing.diff.combo", { where });
      }
    }
  }
  return null;
}

// 変わり方の言葉（表ごとに、足された行と消えた行の数。書き換えは両方に 1 つずつ）
export const changeText = (change) =>
  change === null || change === undefined
    ? msg("timing.noCopy")
    : touched(change)
      ? Object.entries(change)
          .map(([table, c]) => `${table} ${[c.added.length ? msg("timing.added", { n: c.added.length }) : "", c.removed.length ? msg("timing.removed", { n: c.removed.length }) : ""].filter(Boolean).join(msg("timing.andSep"))}`)
          .join(msg("common.listSep"))
      : msg("timing.unchanged");

const TYPING = new Set(["type", "submit"]);
const PRESSING = new Set(["tap", "submit", "enter"]);

// 対照の 2 回（a、b。手ごとの { op, xhr, delta, shape }）から、どの手で試すかを決める。
//   stableShape: 2 回で手のあとの画面の形が同じだった手（画面を比べるのはこの手だけ）
//   late:        [{ from, to }]。to は打つ手、from はその前の 3 手のうち、問い合わせた最も近い手。from から to まで返事を止める。
//                前の窓と重ならないように前から順に取る（窓の中には、打つ手はない）
//   reversed:    打つ手で、2 回とも問い合わせが 2 つ以上あった手
//   writes:      押す手（tap、submit、enter）で、データを変え、2 回とも同じ数の行を変えた手（行の中身の書き換えも入る）
export function planProbes(a, b, { back = 3 } = {}) {
  const n = Math.min(a.length, b.length);
  const stableShape = [];
  const late = [];
  const reversed = [];
  const writes = [];
  const lagged = [];
  let free = 0;
  for (let i = 0; i < n; i += 1) {
    if (a[i].shape === b[i].shape) {
      stableShape.push(i);
    }
    // 返事を 1 手遅らせる手: 問い合わせがあり、次の手がある
    if (a[i].xhr > 0 && b[i].xhr > 0 && i < n - 1) {
      lagged.push(i);
    }
    if (TYPING.has(a[i].op) && a[i].xhr >= 2 && b[i].xhr >= 2) {
      reversed.push(i);
    }
    if (PRESSING.has(a[i].op) && touched(a[i].change) && sameShape(a[i].change, b[i].change)) {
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
  return { stableShape, late, reversed, writes, lagged };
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

const deltaText = (delta) => (delta === null ? msg("timing.noCopy") : Object.keys(delta).length ? Object.entries(delta).map(([table, d]) => `${table} ${d > 0 ? "+" : ""}${d}`).join(msg("common.listSep")) : msg("timing.unchanged"));

// 行が増えた・減った・書き換わった数の、表ごと・足された／消えたごとの多さ
const sizes = (change) => Object.fromEntries(Object.entries(change ?? {}).flatMap(([t, c]) => SIDES.map((side) => [`${t}.${side}`, c[side].length])));

// 待つ間にもう一度押した手、画面を移った手のデータの比べ。control は対照の { delta, change }、probe は試した回のもの、
// stable は対照の 2 回で同じだった欄（stableKeys）。行の数と、変わった行の数と、比べる欄の中身を見る。
// 行の数は同じで、変わった行の数か中身だけが違う指摘には soft: true を付ける（アプリが乱数で書く欄もある。
// Grocy の家事は、次の担当者をくじで選び直し、同じ人が当たれば行を書き換えない。確かめ直してから異常とする）
export function writeFinding(form, control, probe, label, stable) {
  if (!control?.change || !probe?.change) {
    return null;
  }
  const counts = !sameDelta(control.delta, probe.delta);
  const shape = !sameShape(control.change, probe.change);
  const content = counts || shape ? null : contentDiff(control.change, probe.change, stable);
  if (!counts && !shape && !content) {
    return null;
  }
  const soft = counts ? {} : { soft: true };
  const texts = msg(form === "double-action" ? "timing.texts.twice" : "timing.texts.away", { control: changeText(control.change), probe: changeText(probe.change) });
  if (form === "double-action") {
    const was = sizes(control.change);
    const more =
      Object.entries(probe.delta).some(([table, d]) => Math.abs(d) > Math.abs(control.delta[table] ?? 0)) ||
      Object.entries(sizes(probe.change)).some(([key, n]) => n > (was[key] ?? 0));
    if (more) {
      return { kind: "double-action", detail: msg("timing.w.doubleMore", { label, texts }), ...soft };
    }
    // 変わった行の数は同じで、中身が違う（数を 2 回引いた、など）
    return content ? { kind: "double-action", detail: msg("timing.w.doubleContent", { label, content }), ...soft } : null;
  }
  // 何も書かれなかったのは、移ったことで保存が取り消された形（Grocy の Consume の OK は、品目を読み直してから保存を送る。
  // 読み直しの返事の前に移ると、保存は送られない）。データは半端にならないので、記録だけにする
  if (!touched(probe.change)) {
    return { kind: "write-lost", detail: msg("timing.w.lost", { label, control: changeText(control.change) }) };
  }
  return {
    kind: "write-mismatch",
    detail: content
      ? msg("timing.w.awayContent", { label, content })
      : msg("timing.w.awayChange", { label, texts }),
    ...soft,
  };
}

// soft の指摘を確かめ直した結果。again は同じ形をもう 1 回試した手、third は対照の 3 回目の手（進めなければ undefined）。
// 試した回の違いがくり返し、対照が揺れなければ、もとの指摘。そうでなければ data-unsteady（記録だけ）
export function confirmWriteFinding(f, control, again, third, label, stable) {
  const form = f.kind === "double-action" ? "double-action" : "navigate-away";
  const repeat = again ? writeFinding(form, control, again, label, stable) : null;
  const drift = third ? writeFinding("navigate-away", control, third, label, stable) : null;
  if (repeat?.kind === f.kind && third && !drift) {
    return { kind: f.kind, detail: msg("timing.c.confirmed", { detail: f.detail }) };
  }
  const why = !again || !third
    ? msg("timing.c.notReached")
    : drift
      ? msg("timing.c.drift", { change: changeText(third.change) })
      : msg("timing.c.gone", { change: changeText(again.change) });
  return { kind: "data-unsteady", detail: msg("timing.c.unsteady", { detail: f.detail, why }) };
}

// 待つ間に 2 回押して 1 回より多く書いた指摘（f）を、返事を待って 2 回押した手（twice）と比べる。待つ間の 2 回が、待って 2 回より
// 多く書いていなければ、押すたびに書く手（足すボタンなど）として repeat-write（記録だけ）。twice がなければ（そこまで進めない）、
// もとの指摘に、比べられなかったことを添える
export function repeatWriteFinding(f, twice, probe, label, stable) {
  if (!twice?.change) {
    return { ...f, detail: msg("timing.r.notReached", { detail: f.detail }) };
  }
  if (touched(twice.change) && writeFinding("double-action", twice, probe, label, stable) === null) {
    return { kind: "repeat-write", detail: msg("timing.r.repeat", { detail: f.detail, change: changeText(twice.change) }) };
  }
  return { ...f, detail: msg("timing.r.twice", { detail: f.detail, change: changeText(twice.change) }) };
}

export { deltaText, sameShape };
