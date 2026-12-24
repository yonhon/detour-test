// 壊れないかを見る、アプリを知らなくても使える確かめ（README.ja.md の「寄り道を混ぜる」）。
// 比べるのは、アプリが渡すデータの写し（snapshot。表の名前 → 行の配列）と、画面のハッシュ（src/screen.mjs）。
// field_plan の tests/random/ は、アプリの見本（model）で操作の後のデータを見込んで比べる。ここでは見本を持たないので、
// 見込みの要らない決まりだけを見る:
//   どの手でも: 拾われない例外、コンソールのエラー、5xx の応答が出ない
//   読み直し: データも画面も変わらない
//   元に戻してやり直す: 戻すと変更の前のデータに、やり直すと変更の後のデータに戻る
//   窓を開いてキャンセル: データは変わらず、画面は開く前に戻る
//   入力欄に入れる: 通信が落ち着いたあとも、入れた値のまま（src/act.mjs の perform が見る）
//   画面を読むたび: アプリが失敗を知らせる文（アプリの failureText）が新しく出ない（watchFailures）

import { addNote, onScreenRead } from "./screen.mjs";
import { t } from "./i18n.mjs";

// 指摘の種類。break は異常（直すべき）、note は記録に残すだけ（アプリの作りかもしれない）
export const KINDS = {
  exception: "break", // 拾われない例外
  http: "break", // 5xx の応答
  console: "note", // コンソールのエラー（アプリが自分で出すものもある）
  "reload-data": "break", // 読み直すとデータが変わった
  "reload-screen": "note", // 読み直すと画面が変わった（開いていた吹き出しが閉じる、など）
  "undo-wrong": "break", // 元に戻すと、前と違うデータになった
  "undo-none": "note", // 元に戻しても何も変わらない（戻せない操作かもしれない）
  "redo-wrong": "break", // やり直すと、後と違うデータになった
  "cancel-data": "break", // 窓をキャンセルしたのにデータが変わった
  "cancel-screen": "note", // 窓をキャンセルしても、開く前の画面に戻らない
  "input-changed": "break", // 入れた値が、そのあと黙って書き換わった（裏の読み込みが返ってきて書き換えた、など）
  "app-error": "break", // アプリが、失敗を知らせる文（アプリの failureText）を画面に出した（保存できませんでした、など）
  // 返事の時期の確かめ（src/run-timing.mjs）
  "input-changed-notified": "note", // 入れた値が書き換わったが、同時に知らせ（読み上げの通知）が出た
  "input-recreated": "note", // 返事を受けて欄が作り直され、入れた値が消えた（上書きとは分ける）
  "stale-response": "break", // 返事の順番を入れ替えると、手のあとの画面が変わった（古い返事が新しい結果を上書きした、など）
  "double-action": "break", // 返事を待つ間にもう一度押すと、データの変わり方が 1 回のときより多い（記録が 2 つできた、など）
  "write-mismatch": "break", // 返事を待つ間に画面を移ると、データの変わり方が移らないときと違う（保存が途中で切れた、など）
  "data-unsteady": "note", // 行の中身の違いが、確かめ直すと出ないか、対照でも出た（アプリが乱数で書く欄など。比べられない）
  "browser-dialog": "note", // ブラウザーの窓（alert・confirm・prompt）が開いた。道具は OK を押し、文を通知として Jev に渡す
  "new-tab": "note", // 新しいタブが開いた。道具はそのタブを閉じ、同じタブで開き直す
  "repeat-write": "note", // 待つ間に 2 回押すと 2 回分書いたが、返事を待って 2 回押しても同じ（足すボタンなど、押すたびに書く手）
  "write-lost": "note", // 返事を待つ間に画面を移ると、何も保存されなかった（キャンセルと同じ。データは半端にならない）
  "late-screen": "note", // 画面を移ったあとに前の画面の返事が届き、移った先の画面が変わった
};

// 入れた値と、通信が落ち着いたあとの欄の値が同じか。空白と大文字小文字の違い、数の書き方の違い（2 と 2.0、1,000 と 1000、
// $12.50 と 12.5）、候補で補われた形（Chee → Cheese）は同じとみる（アプリが整えただけで、入れたものは失われていない）。
// 2026-12-13、Grocy で品目を選んですぐ数に 2 を入れると、品目の読み込みが返ってきて 1 に戻した
export function sameInput(typed, now) {
  const norm = (x) => String(x ?? "").trim().replace(/\s+/g, " ").toLowerCase();
  const a = norm(typed);
  const b = norm(now);
  if (a === b) {
    return true;
  }
  // 数は、記号と区切りを除いて数として比べる（数のときは、先頭が同じでも別の数とみる。2 が 25 になったら書き換わり）
  const NUMBER = /^-?\d[\d,]*(\.\d+)?$|^-?\.\d+$/;
  const number = (x) => {
    const digits = x.replace(/[^\d.,-]/g, "");
    return NUMBER.test(digits) ? Number(digits.replace(/,/g, "")) : NaN;
  };
  if (NUMBER.test(a)) {
    return number(a) === number(b);
  }
  return a !== "" && b.startsWith(a);
}

// ページの見張り（watchPage）。手を行う部品（src/act.mjs）が、見つけた指摘を見張りに渡すため
const watchers = new WeakMap();
export const report = (page, finding) => watchers.get(page)?.push(finding);

// 画面の木のうち、失敗を知らせる文（pattern）に合う行（字下げと先頭の「- 」を除く）
export function failureLines(tree, pattern) {
  return (tree ?? "")
    .split("\n")
    .map((line) => line.replace(/^\s*-\s*/, "").trim())
    .filter((line) => pattern.test(line));
}

// アプリが拾って画面で知らせる失敗を、異常（app-error）として見張りに渡す。拾われない例外にならないので、ほかの確かめでは
// 見えない（2026-12-16、field_plan の #17 と、仕込んだ保存の失敗。docs/report-2026-12-16-field_plan-trials.md の 3.10・3.11）。
// 画面を読むたびに（src/screen.mjs の readScreen）、合う行が前に読んだときになければ渡す。窓が開いているときは窓の中だけを
// 読むので、窓の後ろに出ていた行は、窓のない画面を読んで消えていたときにだけ忘れる（窓を閉じるたびに数え直さない）
export function watchFailures(page, pattern) {
  if (!pattern) {
    return;
  }
  let shown = new Set();
  onScreenRead(page, (tree, modal) => {
    const now = failureLines(tree, pattern);
    for (const line of now) {
      if (!shown.has(line)) {
        report(page, { kind: "app-error", detail: line.slice(0, 300) });
      }
    }
    shown = modal ? new Set([...shown, ...now]) : new Set(now);
  });
}

// 写しを、表ごとに id で並べた文字に直す（行の並びの違いは比べない）
export function normalize(snapshot) {
  const out = {};
  for (const [table, rows] of Object.entries(snapshot ?? {})) {
    out[table] = rows
      .map((row) => JSON.stringify(row, Object.keys(row).sort()))
      .sort();
  }
  return out;
}

// 2 つの写しの違い。同じなら null。違えば、表ごとに「足された・消えた行の数」と、例として 1 行ずつ
export function diffSnapshots(a, b) {
  const x = normalize(a);
  const y = normalize(b);
  const parts = [];
  for (const table of [...new Set([...Object.keys(x), ...Object.keys(y)])].sort()) {
    const before = new Set(x[table] ?? []);
    const after = new Set(y[table] ?? []);
    const gone = [...before].filter((row) => !after.has(row));
    const added = [...after].filter((row) => !before.has(row));
    if (gone.length || added.length) {
      const sample = (rows) => (rows.length ? t("inv.sample", { row: rows[0].slice(0, 160) }) : "");
      parts.push(`${table}: -${gone.length}${sample(gone)} +${added.length}${sample(added)}`);
    }
  }
  return parts.length ? parts.join("\n") : null;
}

const same = (a, b) => diffSnapshots(a, b) === null;

// 2 つの画面の木の違い。前だけにある行と後だけにある行を、それぞれ limit 行まで（行の数は重ねて数える）
export function treeDiff(a = "", b = "", limit = 3) {
  const count = (tree) => {
    const m = new Map();
    for (const line of tree.split("\n")) m.set(line, (m.get(line) ?? 0) + 1);
    return m;
  };
  const x = count(a);
  const y = count(b);
  const only = (p, q) => [...p].filter(([line, n]) => n > (q.get(line) ?? 0)).map(([line]) => line.trim());
  const gone = only(x, y);
  const added = only(y, x);
  const show = (sign, lines) => lines.slice(0, limit).map((line) => `${sign} ${line.slice(0, 120)}`).concat(lines.length > limit ? [`${sign} ${t("inv.moreLines", { n: lines.length - limit })}`] : []);
  return [...show("-", gone), ...show("+", added)].join("\n");
}

// データの写しが取れないとき（null）は、データを比べない
const comparable = (a, b) => a !== null && a !== undefined && b !== null && b !== undefined;

// 回のあいだの、データの写しと直前の変更を持つ。data は回の始めの写し（取れなければ null）。
//   data:   いまの写し
//   last:   直前のデータの変更（{ label, before, after }）。元に戻すの確かめで比べる。なければ null
//   record: 手のあとの写しを渡す。データが変わっていれば、直前の変更にする
//   sync:   手ではない確かめ（読み直し、元に戻してやり直す）のあとの写しを渡す。直前の変更は替えない
//   forget: 直前の変更を忘れる（読み直すと、元に戻すの履歴が消える）
// この回で一度見たデータに戻った変更は、アプリの元に戻す・やり直すを手として押したものとみて、直前の変更にしない（last を null に
// する）。次の元に戻すは、その変更ではなく、もう 1 つ前の操作を戻すので、比べると誤って undo-wrong になる（2026-12-24、field_plan の
// fuzz）。押した部品の名前では見分けない。保存が遅れると、変更が次の手のものに数えられる
export function changeTracker(data) {
  const seen = new Set();
  // 行のない表は、表がないのと同じに扱い、表の並びの違いは比べない（diffSnapshots と揃える）
  const keyOf = (snapshot) => JSON.stringify(Object.entries(normalize(snapshot)).filter(([, rows]) => rows.length).sort());
  const tracker = {
    data: null,
    last: null,
    record(label, next) {
      const before = tracker.data;
      if (comparable(before, next) && !same(before, next)) {
        tracker.last = seen.has(keyOf(next)) ? null : { label, before, after: next };
      }
      tracker.sync(next);
    },
    sync(next) {
      tracker.data = next;
      if (next !== null) {
        seen.add(keyOf(next));
      }
    },
    forget() {
      tracker.last = null;
    },
  };
  tracker.sync(data);
  return tracker;
}

// 元に戻してやり直したときの指摘。change は直前のデータの変更（before と after）、undone・redone はそのあとの写し。
// 直前の変更がなければ（null。記録の再生で、記録したときと違って変更がないとき）比べない
export function undoFindings(change, undone, redone) {
  if (!change || !comparable(undone, change.after) || !comparable(redone, change.before)) {
    return [];
  }
  if (same(undone, change.after)) {
    return [{ kind: "undo-none", detail: t("inv.undoNone", { label: change.label }) }];
  }
  const findings = [];
  if (!same(undone, change.before)) {
    findings.push({ kind: "undo-wrong", detail: `${t("inv.undoWrong", { label: change.label })}\n${diffSnapshots(change.before, undone)}` });
  }
  if (!same(redone, change.after)) {
    findings.push({ kind: "redo-wrong", detail: `${t("inv.redoWrong", { label: change.label })}\n${diffSnapshots(change.after, redone)}` });
  }
  return findings;
}

// 読み直したときの指摘
export function reloadFindings(before, after) {
  const findings = [];
  const data = comparable(before.data, after.data) ? diffSnapshots(before.data, after.data) : null;
  if (data) {
    findings.push({ kind: "reload-data", detail: `${t("inv.reloadData")}\n${data}` });
  }
  if (before.hash !== after.hash) {
    findings.push({ kind: "reload-screen", detail: `${t("inv.reloadScreen", { from: before.path, to: after.path })}\n${treeDiff(before.tree, after.tree)}` });
  }
  return findings;
}

// 窓を開いて Escape で閉じたときの指摘。before は開く前、after は閉じた後
export function cancelFindings(before, after, label) {
  const findings = [];
  const data = comparable(before.data, after.data) ? diffSnapshots(before.data, after.data) : null;
  if (data) {
    findings.push({ kind: "cancel-data", detail: `${t("inv.cancelData", { label })}\n${data}` });
  }
  if (before.hash !== after.hash) {
    findings.push({ kind: "cancel-screen", detail: `${t("inv.cancelScreen", { label })}\n${treeDiff(before.tree, after.tree)}` });
  }
  return findings;
}

// where（コンソールのエラーの出どころ）が、ページと別のサーバーか
export function isExternal(where, pageUrl) {
  try {
    return Boolean(where) && /^https?:/.test(where) && new URL(where).origin !== new URL(pageUrl).origin;
  } catch {
    return false;
  }
}

const isSameOrigin = (url, pageUrl) => {
  try {
    return new URL(url).origin === new URL(pageUrl).origin;
  } catch {
    return false;
  }
};

// 例外、コンソールのエラー、5xx を拾い続ける。drain() で、前に drain してからのぶんを指摘の形で返す。
// 木に出ない 2 つの出来事も、ここで受ける（どのアプリの fresh も、ページを作った直後にこれを呼ぶので）:
//   ブラウザーの窓（alert・confirm・prompt）: 開いている間はページが止まり、画面を読めない。道具が OK を押し、窓の文を
//     次の手まで通知として Jev に渡す（目的を持って消すを押した人は、ふつう OK を押す）。何もしないと Playwright は窓を
//     閉じ、confirm は「いいえ」になる（2026-12-13、patterns の confirm で消す手が効かず、alert の文は Jev に届かなかった）
//   新しいタブ: 道具は 1 つのタブだけを読むので、開いたタブを閉じ、その URL を同じタブで開き直す（patterns の new-tab）。
//     開き直すのは、アプリと同じ出どころのときだけ（Actual のヘルプのような外のサイトへ移ると、アプリに戻れない）。
//     元のタブには戻れないので、目的の途中で別のタブを開く作り（Grocy の REST API の画面）では、そこで止まることがある
export function watchPage(page) {
  let found = [];
  watchers.set(page, { push: (finding) => found.push(finding) });
  page.on("dialog", (dialog) => {
    const accepted = dialog.type() !== "alert";
    const text = t("inv.browserDialog", { type: dialog.type(), message: dialog.message().slice(0, 200), accepted });
    addNote(page, text);
    found.push({ kind: "browser-dialog", detail: text });
    dialog.accept().catch(() => {});
  });
  page.on("popup", async (popup) => {
    await popup.waitForURL((url) => url.href !== "about:blank", { timeout: 3000 }).catch(() => {});
    const url = popup.url();
    await popup.close().catch(() => {});
    const same = isSameOrigin(url, page.url());
    const text = t("inv.newTab", { url, same });
    addNote(page, text);
    found.push({ kind: "new-tab", detail: url });
    if (same) {
      await page.goto(url).catch(() => {});
    }
  });
  page.on("pageerror", (error) => {
    const where = stackOf(error.stack);
    const stack = stackOf(error.stack, STACK_DEPTH);
    found.push({ kind: "exception", detail: error.message.split("\n")[0].slice(0, 300), ...(where ? { where } : {}), ...(stack !== where ? { stack } : {}) });
  });
  page.on("console", (message) => {
    if (message.type() === "error") {
      const where = message.location()?.url;
      // アプリとは別のサーバー（Actual の更新の知らせが問い合わせる GitHub の API）のエラーは、外の都合（回数の上限）で
      // 出たり出なかったりする。記録の再生で比べるときに除けるように、印を付ける（src/replay.mjs）
      const external = isExternal(where, page.url());
      found.push({ kind: "console", detail: `${message.text().split("\n")[0].slice(0, 300)}${where ? t("common.paren", { text: where.slice(0, 120) }) : ""}`, ...(external ? { external } : {}) });
    }
  });
  page.on("response", (response) => {
    if (response.status() >= 500) {
      found.push({ kind: "http", detail: `${response.status()} ${response.request().method()} ${response.url().slice(0, 200)}` });
    }
  });
  return {
    drain() {
      const out = found;
      found = [];
      return out;
    },
  };
}

// 結果（1 回ごとの findings）を、種類ごとに数える
export function breakTally(results) {
  const counts = {};
  // コンソールのエラーは、同じ文がくり返し出るので、文ごとにまとめて多い順に 5 つ
  const messages = {};
  for (const r of results) {
    for (const f of r.findings ?? []) {
      counts[f.kind] = (counts[f.kind] ?? 0) + 1;
      if (f.kind === "console") {
        messages[f.detail] = (messages[f.detail] ?? 0) + 1;
      }
    }
  }
  const breaks = Object.entries(counts).filter(([kind]) => KINDS[kind] === "break");
  const notes = Object.entries(counts).filter(([kind]) => KINDS[kind] !== "break");
  const list = (pairs) => (pairs.length ? pairs.map(([kind, n]) => `${kind} ${n}`).join(t("common.listSep")) : t("common.none"));
  const top = Object.entries(messages)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([detail, n]) => `  ${t("inv.consoleTimes", { n, detail })}`);
  return [t("inv.breaks", { list: list(breaks) }), t("inv.notes", { list: list(notes) }), ...top].join("\n");
}

// 異常の一覧（目的・動かし手・回・手ごとに 1 行。詳しい違いは字下げして続ける）
// 例外の出た場所。スタックの上から depth 個（既定 3）の関数と、ファイルの名前と行（出どころは除く）。データが積み重なって
// 起きる例外は縮められないことがあり、1 行目だけでは場所が分からなかった（2026-12-13、field_plan の 1 万手の区切りの null の
// split）。記録の where は 3 段（報告の行に出す）、stack は STACK_DEPTH 段まで（3 段では、同じ addDays の例外がどこから
// 呼ばれたかを分けられなかった。2026-12-15）
export const STACK_DEPTH = 12;

export function stackOf(stack, depth = 3) {
  const frames = String(stack)
    .split("\n")
    .filter((line) => /^\s+at /.test(line))
    .slice(0, depth)
    .map((line) => {
      const m = line.trim().match(/^at (?:(.+?) \()?(.+?):(\d+):\d+\)?$/);
      return m ? `${m[1] ? `${m[1]} ` : ""}${m[2].replace(/^[a-z]+:\/\/[^/]+\//, "")}:${m[3]}` : line.trim().slice(3);
    });
  return frames.join(" ← ");
}

export function breakReport(results) {
  const lines = [];
  for (const r of results) {
    for (const f of r.findings ?? []) {
      if (KINDS[f.kind] !== "break") {
        continue;
      }
      const [head, ...rest] = f.detail.split("\n");
      lines.push(`- ${r.goal === null ? "" : `${r.goal} `}${r.driver} ${t("inv.runStep", { run: r.run, step: f.step })} ${f.kind}: ${head}${f.where ? t("common.paren", { text: f.where }) : ""}`);
      lines.push(...rest.map((line) => `    ${line}`));
    }
  }
  return lines.length ? lines.join("\n") : t("inv.noBreaks");
}
