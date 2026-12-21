// アプリの部品の決まり。試すアプリごとに、部品のファイル（app.mjs など）が、次の形のオブジェクトを default で出す
// （README.ja.md の「アプリの部品」）。回し方の本体（src/run-*.mjs）は、これだけを受け取って動く。
//
//   要るもの
//     name         アプリの名前（記録に残す。再生で、別のアプリの記録を取り違えないため）
//     description  Jev に渡すアプリの説明（1 文。英語）
//     goals        目的（{ g1: { text, values, reached(page), checks, start } }。src/judge-check.mjs と README.ja.md の「目的と判定」）。
//                  start(page) はなくてもよい。fresh で開いたあと、その目的の始めの場所（タブや画面）へ移る手順。scenario・chaos・replay・
//                  replay --late・verify goals は、どれも fresh のあとにこれを流してから始める（openFor）。
//                  milestones はなくてもよい。途中の目印 [{ name, check(page) }]（src/milestones.mjs）。Jev には見せない
//     fresh(browser, { fault, data })  新しい文脈で、目的の始めの画面を開く。返すのは { context, page, watcher }。
//                  data は dump が返した文字（あれば、始めのデータの代わりにそれを入れて開く。dump がなければ渡さない）。
//                  watcher は、ページを作った直後に src/invariants.mjs の watchPage(page) で作る（開く途中のエラーも拾う）。
//                  ログインが要るなら、ここで行う（パスワードはリポジトリに置かず、外のファイルから読む）
//     ready(page, { timeout, soft })  読み直したあとに、画面が出そろうまで待つ。soft なら、待ち切れても投げない
//   なくてもよいもの
//     snapshot(page)  データの写し（{ 表: 行の並び }。読めなければ null）。ないと、データの確かめ
//                     （読み直し・元に戻す・Escape でデータが変わらないか）をしない
//     undo            元に戻す・やり直すのキー（{ undo: "Control+z", redo: "Control+Shift+z" }）。snapshot もないと使わない
//     version()       アプリの版（git のコミットなど）。記録に残し、再生で版が違えば知らせる。scenario・chaos は回ごと、fuzz は
//                     区切りごとにも読み直し、変わっていれば知らせて、その回の記録に印（versionChanged）を付ける。流している間に
//                     アプリのファイルを直すと、あとの回は別のアプリを試すことになるため。コミットしていない変更も版に入れると
//                     （差分のハッシュなど）、それも見分けられる。何度も呼ぶので、すぐ返るものにする
//     launch()        ブラウザーの起動。なければ src/browser.mjs の launch
//     apiOrigins()    画面と別の出どころにある、アプリの API の出どころの並び（["http://127.0.0.1:55321"] など）。
//                     返事の時期の確かめ（src/run-timing.mjs）は、画面の出どころとこれらへの問い合わせを止めて数える。
//                     なければ画面の出どころだけ（Supabase のように API が別のポートにあるアプリでは、何も止まらない）
//     dump(page)      保存したデータの全体（履歴の表も入れる）を 1 つの文字で返す。fresh の data に渡すと、同じデータで開ける。
//                     あると、広く探す（src/run-explore.mjs）の速い区切りが、データを初めに戻さず次の区切りへ持ち越す
//     faults          異常の確かめの感度を見る手順（src/run-fault-check.mjs）。なければ、そのコマンドは使えない
//     faultsReady(page)  不具合を仕込む差分が当たっているか。当たっていなければ、異常の確かめを止める
//     failureText     アプリが失敗を知らせる文に合う正規表現（/保存できませんでした/ など）。画面に新しく出たら、異常（app-error）に
//                     数える（src/invariants.mjs の watchFailures）。アプリが失敗を拾って画面で知らせるだけのときは、ほかの確かめでは
//                     見えない。アプリの外の都合で毎回出る文（止めている外の通信の読み込みの失敗など）は入れない
//     resets          true なら、fresh が開くたびにデータを初めの状態に戻す（作り物のデータを入れ直す、DB を書き戻す）。
//                     scenario と chaos は、これがあるアプリでだけ、既定で始める前に見回す（src/places.mjs の lookAround。
//                     始めの画面の部品を全部押すので、データを戻せないアプリでは、削除などで本当のデータを変えるおそれがある）

import { watchFailures } from "./invariants.mjs";
import { t } from "./i18n.mjs";

const REQUIRED = {
  name: "string",
  description: "string",
  goals: "object",
  fresh: "function",
  ready: "function",
};
const OPTIONAL = {
  snapshot: "function",
  undo: "object",
  version: "function",
  launch: "function",
  apiOrigins: "function",
  faults: "object",
  faultsReady: "function",
  dump: "function",
  resets: "boolean",
  failureText: "object",
};

// 部品の形を確かめる。足りない・形の違う部品があれば、まとめて投げる
export function checkApp(app) {
  const problems = [];
  if (!app || typeof app !== "object") {
    throw new Error(t("app.noDefault"));
  }
  for (const [key, type] of Object.entries(REQUIRED)) {
    if (typeof app[key] !== type || app[key] === null) {
      problems.push(t("app.missingPart", { key, type }));
    }
  }
  for (const [key, type] of Object.entries(OPTIONAL)) {
    if (app[key] !== undefined && (typeof app[key] !== type || app[key] === null)) {
      problems.push(t("app.wrongPart", { key, type }));
    }
  }
  if (app.failureText !== undefined && !(app.failureText instanceof RegExp)) {
    problems.push(t("app.failureText"));
  }
  if (app.undo && (typeof app.undo.undo !== "string" || typeof app.undo.redo !== "string")) {
    problems.push(t("app.undoShape"));
  }
  if (app.goals && typeof app.goals === "object") {
    if (Object.keys(app.goals).length === 0) {
      problems.push(t("app.noGoals"));
    }
    for (const [id, goal] of Object.entries(app.goals)) {
      if (typeof goal.text !== "string" || typeof goal.reached !== "function") {
        problems.push(t("app.goalShape", { id }));
      }
      if (goal.start !== undefined && typeof goal.start !== "function") {
        problems.push(t("app.goalStart", { id }));
      }
      if (goal.milestones !== undefined && !(Array.isArray(goal.milestones) && goal.milestones.every((m) => typeof m?.name === "string" && typeof m.check === "function"))) {
        problems.push(t("app.goalMilestones", { id }));
      }
      // 入力欄に入れる候補の値。文字の並びでないと、入れるときに Playwright が投げる（2026-12-13、{} と書いて押し損ねた）
      if (goal.values !== undefined && !(Array.isArray(goal.values) && goal.values.every((v) => typeof v === "string"))) {
        problems.push(t("app.goalValues", { id }));
      }
    }
  }
  if (problems.length) {
    throw new Error(t("app.incomplete", { name: app.name, problems }));
  }
  return app;
}

// 目的の始めの画面を開く。fresh で開き、目的に start があれば流して、画面が出そろうまで待つ。start が失敗したら文脈を閉じて投げる
export async function openFor(app, browser, goal, options = {}) {
  const opened = await app.fresh(browser, options);
  watchFailures(opened.page, app.failureText);
  if (goal?.start) {
    try {
      await goal.start(opened.page);
      await app.ready(opened.page, { soft: true });
    } catch (error) {
      await opened.context.close().catch(() => {});
      throw new Error(t("app.startFailed", { reason: error.message.split("\n")[0] }));
    }
  }
  return opened;
}

// アプリの API の出どころ（画面の出どころのほかに）。URL を出どころに揃える
export const apiOriginsOf = (app) => (typeof app.apiOrigins === "function" ? app.apiOrigins().map((url) => new URL(url).origin) : []);

// データを持ち越せるか（dump があるか）
export const canCarry = (app) => typeof app.dump === "function";

// データの写しがあるか、元に戻すの確かめができるか
export const hasData = (app) => typeof app.snapshot === "function";
export const hasUndo = (app) => hasData(app) && Boolean(app.undo?.undo && app.undo?.redo);

// データの写し。なければ null（src/invariants.mjs は、null のときデータを比べない）
export const snapshotOf = (app, page) => (hasData(app) ? app.snapshot(page) : null);

// アプリの版。version がなければ null、読めなければその訳
async function versionOf(app) {
  if (!app.version) {
    return null;
  }
  return Promise.resolve()
    .then(() => app.version())
    .catch((error) => t("app.versionUnread", { reason: error.message.split("\n")[0] }));
}

// 記録に残すアプリの情報
export async function appInfo(app) {
  return { name: app.name, version: await versionOf(app), data: hasData(app), undo: hasUndo(app) };
}

// 流している途中に、アプリの版が変わったかを見る。first は始めの版（appInfo の version）。返す関数は、呼ぶたびに版を読み直し、
// 前に読んだ版と違えば { before, after } を、同じなら null を返す（version がなければ、いつも null）
export function versionWatch(app, first) {
  let current = first;
  return async () => {
    if (!app.version) {
      return null;
    }
    const now = await versionOf(app);
    if (now === current) {
      return null;
    }
    const change = { before: current, after: now };
    current = now;
    return change;
  };
}

// 版が途中で変わった回の知らせ。runs は回の記録、label は回の名前を作る関数。印のある回がなければ null
export function versionChangedNote(runs, label) {
  const changed = runs.filter((r) => r.versionChanged).map(label);
  return changed.length ? t("app.versionChangedRuns", { runs: changed.join(t("common.listSep")) }) : null;
}

// しなかった確かめの知らせ。全部できるなら null
export function capabilityNote(app) {
  if (!hasData(app)) {
    return t("app.noSnapshot");
  }
  if (!hasUndo(app)) {
    return t("app.noUndo");
  }
  return null;
}

// 始める前に見回すか（src/places.mjs）。--no-look-around なら見回さない。データを戻せるアプリ（resets）なら既定で見回す。
// 戻せないアプリで --look-around を付けたら、見回さずに止める（押した部品が本当のデータを変えるおそれがある）
export function lookAroundOf(app, args = {}) {
  if ("no-look-around" in args) {
    return false;
  }
  if ("look-around" in args && app.resets !== true) {
    throw new Error(t("app.noResets", { name: app.name }));
  }
  return app.resets === true;
}

// 目的の番号を並べる。--goals があればその順に、知らない番号があれば投げる
export function goalIdsOf(app, list) {
  const ids = list ? String(list).split(",") : Object.keys(app.goals);
  const unknown = ids.filter((id) => !app.goals[id]);
  if (unknown.length) {
    throw new Error(t("app.unknownGoals", { unknown, known: Object.keys(app.goals) }));
  }
  return ids;
}
