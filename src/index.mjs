// detour-test の入口（package.json の exports の "."）。アプリの部品（trials/<アプリ>/app.mjs、README.ja.md の「アプリの部品」）を
// 書く人が読むものだけを出す。ここにないものは外から読めない（exports があると、Node はほかのファイルを直接読ませない）。
// 版を上げるときに形を守るのは、ここに出すものと、アプリの部品の決まり（src/app.mjs の頭）だけ。
//   watchPage(page)                      fresh の中で、ページを作った直後に見張りを作る（要る）
//   settle(page)                         画面が落ち着くまで待ち、画面を読む（異常の手順を書くとき）
//   stateOf(page, app, screen)           データの写しと画面の形をまとめて控える（同じ）
//   reloadCheck(page, app, before)       読み直して、データと画面が変わらないかを見る（同じ）
//   undoRedo(page, app, lastChange)      元に戻してやり直し、前と後のデータに戻るかを見る（同じ）
//   cancelCheck(page, app, before, beforeScreen, open, label)  窓を開いて Escape で閉じ、変わらないかを見る（同じ）
//   checkApp(app)                        部品の形を確かめる（自分のテストで使う）
export { checkApp } from "./app.mjs";
export { cancelCheck, reloadCheck, stateOf, undoRedo } from "./detour.mjs";
export { watchPage } from "./invariants.mjs";
export { settle } from "./screen.mjs";
