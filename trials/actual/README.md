# Jev の試し: Actual Budget を読み上げの木だけで操作する

field_plan の Jev の比べ（`field_plan/tests/random/compare-core.mjs`）を、ほかのアプリでも使えるかを見る試し（2026-12-12）。
アプリの決まりは書かず、画面の読み上げの木（Playwright の `ariaSnapshot()`）だけを Jev に渡し、押せる・入れられる部品から自動で並べた候補で、目的に向かわせる。
読み上げの木で読めない所は、画面読み上げを使う人にも分かりにくい所なので、Jev が迷う所はアクセシビリティの見直し候補にもなる。

- 題材: `C:\Users\kyonh\Project\third_party\actual`（actualbudget/actual の浅いクローン。5c5dc04、2026-12-11）。手を入れていない。
- 送るデータ: 「Try the demo」の作り物の家計簿だけ。本物のデータの家計簿では流さない（本物のデータを Jev に送らないため）。
- Playwright: この PC のグローバルの playwright-core 1.65.0 と、インストール済みの Chrome（ダウンロードはしない）。

## 流し方

1. Actual を立ち上げる（`yarn start` は Windows の cmd でシェルのスクリプトが動かず止まるので、vite を直接動かす）。

   ```
   cd /c/Users/kyonh/Project/third_party/actual/packages/desktop-client
   PORT=3001 REACT_APP_BACKEND_WORKER_HASH=dev node ../../.yarn/releases/yarn-4.19.0.cjs vite --mode=browser --port 3001
   ```

2. 試しを流す（リポジトリの一番上から）。`trial.cjs` は最初の試しで、field_plan の `jev.mjs` を読む。`--driver random` は Jev を呼ばない（道具を確かめるとき）。

   ```
   node trials/actual/trial.mjs --driver random --steps 10
   TYPESAFE_API_KEY="$(cat ~/.config/typesafe/api-key)" node trials/actual/trial.mjs --driver jev --steps 15
   ```

   `runs/` に、手ごとの記録（候補の数、選んだ手、Jev の確率の上位 3 つ）と、終わりの画面の写しを残す。

## 最初の試し（trial.cjs）の作り

- 候補: 読み上げの木の、押せる・入れられる部品（button、link、textbox、checkbox など）すべて。入力欄には、目的に出てくる値を入れる手（Enter を押す・押さない）を足す。名前のない部品は「unnamed button (line n)」と出す。ほかに Escape と Enter。
- 窓（モーダル）が開いて後ろの画面が inert のときは、いちばん上の窓の中だけを読む。`ariaSnapshot()` は inert の部品も出すので、そのままだと押せない後ろの部品まで候補になった。
- Jev に渡すもの: 行番号付きの読み上げの木、目的、これまでの手と結果（画面が変わったか）。
- 行き詰まり: 画面が 5 手続けて変わらないか、同じ画面に 5 回戻ったら打ち切る。

## 2026-12-12 の結果（Jev、目的ごとに 1 回、上限 15 手、29 回の問いで $0.006）

| 目的 | 結果 | 様子 |
|---|---|---|
| g1 privacy mode を入れる | 1 手で届いた | 名前つきのボタン |
| g2 口座「Trial Wallet」を足す（予算の外、残高 50） | 5 手で届いた | 窓の入力欄とチェックボックスに名前があり、迷わなかった（確率 0.6〜1.0） |
| g3 分類のまとまり「Farm」を足す | 3 手で届いた | |
| g4 分類「Gift」の名前を「Gifts」に変える | 8 手で行き詰まり | 分類ごとのメニューのボタンに名前がない（予算の表に 16 個）。Jev は名前のないボタンと金額のボタンのあいだで迷い続けた（確率 0.19〜0.40） |
| g5 取引を入れる（支払先「Farm stand」、12.50） | 12 手で行き詰まり | 「Add New」で開く入力の行で、支払先と金額の欄が名前つきの入力欄として出ない。Jev は列の見出しのボタン「Payee」「Payment」（並べ替え）を欄と取り違え、支払先を検索の欄に入れた。そのあと「Add New」をくり返した |

g4 と g5 は、Jev を呼ぶ前に読み上げの木を読んで見込んだ「読めない所」と同じ場所で迷った。
道具の誤りも先に見つかった（inert の部品を候補に入れていた、重なった窓の下の窓を読んでいた）。でたらめの選び方で流して、押せなかった手の理由を見て直した。
