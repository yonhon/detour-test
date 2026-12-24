# 公開までの工程と進捗

detour-test を公開し、field_plan の乱数のテストを detour-test に置き換えるまでの工程。済んだら印を付け、下の「進捗の記録」に日付と一緒に足す。決めたことを変えるときは、「決めたこと」（公開のあとも続く決めは `docs/decisions.md`）を直し、記録にも残す。

## やりたいこと

| 印 | 中身 |
|---|---|
| A | README.md を含む文書を、field_plan を例にして、今のコードに合わせて書き直す |
| B | field_plan の乱数のテスト（`tests/random/`）を、detour-test に置き換える |
| C | README.md を README.ja.md にし、英語の README.md を作る |
| D | 道具の出力を、英語と日本語で切り替えられるようにする |
| E | 第三者が `npm install` で detour-test を入れられるようにする |

## 決めたこと（2026-12-16）

公開のあとも続く決め（ライセンス、第三者のコード、npm の名前、TypeSafe の利用条件、入口、言語、用語など）は、`docs/decisions.md`（英語）に移した（2026-12-17）。ここには、公開までの進め方の決めだけを残す。

- **順序**: E の作り（段 1）→ B（段 2）→ D（段 3）→ A（段 4）→ C（段 5）→ E の公開（段 6）。
  - A を先にすると、D（出力の文が変わる）と B（足りない機能が見つかる）のあとで書き直しになる。
  - B には、field_plan から detour-test を部品として入れる手段（段 1）が要る。
  - C は、固まった A を訳す。
- **公開する**。GitHub のリポジトリ（今は private）と npm。
- **段 2 の作り**（2026-12-16）:
  - 置き場所は field_plan の `tests/detour/`（`app.mjs`・`goals.mjs`・`store.mjs`・`faults.mjs`）。そこに専用の `package.json` を置き、detour-test を `devDependencies` に入れる（field_plan の `mutation/` と同じく、一番上に `package.json` を置かない）。段 6 までは手元の detour-test を指す（`file:../../../detour-test`）。始めのデータと記録の読み方は、部品の中に持たせる。
  - ふだんの通しテストの `tests/e2e/random.test.mjs` の代わりに、Jev を呼ばない短い `fuzz`（20 秒ほど）を入れる。種は毎回変え、使った種と流し直すコマンドを出す。落ちたら同じ種で流し直し、再現すれば不具合、しなければ時間の揺れとして `docs/e2e-runs.md` に書く。揺れて落ちるようなら入れない。
  - 画面の見せ方を変えたときは、Jev の `scenario` の前に、基準の記録を `replay` で流す（ただで、道筋のずれが分かる）。
  - 目的を足す: 作付を足す・消す・並べ直す・品目を選び直す（`planting-*`）、記録のある作付を消す・作付と記録をまたぐ（`mixed-*`）。始めのデータに品目を 1 つ足す。
  - detour-test の `trials/field_plan/` は、移したあと消す。`trials/field_plan/generalized-tests.md` は `docs/report-2026-12-16-field_plan-trials.md` に移し、以後は更新しない。
  - `app/updates.json` には足さない（アプリの変更ではない）。
- **B の範囲**: `tests/random/` を全部置き換える。機能が同等でなくてよい（detour-test の `chaos`・`fuzz` は、これを置き換えるために作った）。

| field_plan のテスト | していること | 置き換え先 |
|---|---|---|
| `strip-compare`・`planting-compare`・`mixed-compare` | 決まりの手・Jev・でたらめで同じ目的を解かせて比べる | `scenario` |
| `strip-goal`・`planting-goal`・`record-goal`・`mixed-goal` | 7 割は目的へ、3 割は寄り道。操作のたびに見本で結果を見込んで比べる | `chaos` |
| `strip.mjs` | 畝の図ででたらめに操作し、決まりを確かめる | `fuzz` |
| `tests/e2e/random.test.mjs` | `mixed-goal`・`strip-goal` を種 1 つで、ふだんの通しテストに入れる | 段 2 で決める（下の「決めていないこと」） |
| `compare-core`・`compare-host`・`jev.mjs`・`tools.mjs`・各 `*-model.mjs`、`tests/compare-core.test.mjs` | 上のテストの部品と、そのテスト | 上を置き換えれば使う所がなくなり、消せる |

置き換えで失うもの（受け入れる）: 見本の確かめ（アプリが画面でも DB でも一貫して間違った結果を保存したことに気づく。例: 畝の幅のずれ、農薬の使用回数の数え違い、「本剤 n 回目」の数）、画面と DB の畝が同じかの確かめ、Jev の 1 手ごとに目的に近づいたかの割合（`scenario` は、届いたかと途中の目印で測る）。

消せる条件: detour-test の field_plan の部品は、今 field_plan の `tests/random/record-model.mjs`（`recordSeed`、`recordLayout`）と `tests/e2e/browser.mjs`（`ID`）を読んでいる。部品を field_plan に移すときに、始めのデータと記録の読み方を部品の中に持たせる（`ID` は `tests/e2e/browser.mjs` に残るので、そのまま読んでよい）。

## 決めていないこと

| いつまでに | 中身 |
|---|---|
| ~~段 6~~ | ~~Linux・Mac で確かめるか（CI を足すか）~~ 足した（2026-12-17。`docs/decisions.md` の Continuous integration） |

## 工程

### 段 0: 決めごと（済み）

- [x] 順序、公開、ライセンス、npm の名前、TypeSafe の利用条件、B の範囲（2026-12-16）

### 段 1: npm の部品の作り（E の前半。公開はしない）

- [x] Actual のコードを含む差分を外し、`THIRD_PARTY_NOTICES.md` を置く（2026-12-16）
- [x] `LICENSE`（MIT、yonhon）を置き、README から `LICENSE` と `THIRD_PARTY_NOTICES.md` を指す（2026-12-16）
- [x] `exports`（入口 `src/index.mjs`）と、部品が入口から読む形（`trials/` の 3 つとも。`test/index.test.mjs` が見る）（2026-12-16）
- [x] `package.json`: `version` 0.1.0、`bin`（`detour`）、`files`（`detour.mjs` と `src/` だけ）、`engines`、`peerDependencies`（2026-12-16。`private` は段 6 で外す）
- [x] `trials/` の固定のパスをなくした。既定は detour-test と同じ階層（`../field_plan`、`../third_party/actual`）、ほかの所なら環境変数 `FIELD_PLAN`・`ACTUAL_CLONE`（2026-12-16）
- [x] `npm pack` で固め、別のフォルダーに入れて、field_plan の部品の写しで `npx detour verify faults` が動くのを確かめた（33 ファイル、124 kB。`playwright-core` は npm から 1.66.0 が入り、それで動いた）（2026-12-16）
- [x] 全体のテストを流す（160/160）
- [x] `trials/actual/trial.cjs`（最初の試し）を外した（2026-12-16）。この PC のグローバルの `playwright-core` と、field_plan の `tests/random/jev.mjs` を固定のパスで読んでいて、段 2 のあとは動かなくなるため。今の `scenario` に置き換わっている

### 段 2: field_plan の乱数のテストを置き換える（B。field_plan のリポジトリでの作業）

field_plan の作業は、field_plan の決まり（`AGENTS.md`、`CLAUDE.md` の通しテスト・jev-lint・`docs/e2e-runs.md`）に従う。

- [x] field_plan に detour-test を開発用の部品として入れる（`tests/detour/package.json`。`file:../../../detour-test`）
- [x] `trials/field_plan/` の部品と目的を field_plan の `tests/detour/` に移す。始めのデータ（`seed.mjs`）と記録の読み方を、部品の中に持たせる
- [x] 工程の計画と、作付と記録を混ぜる場面の目的 g5〜g10 と目印を足す。品目「別の菜」（マルチあり）を足す
- [x] `verify goals`（14 目的）・`verify faults`（5 つ）を通す
- [x] 基準を取る: `scenario --runs 3`（見回しあり 19/42、なし 7/42）、`chaos --runs 3`（14/42）。field_plan の `docs/jev-runs.md` を置き換えた。g5・g6・g8〜g10 は 0/9（作付の入口「＋ 作業を入力」を Jev が結び付けない。そのまま基準にした）
- [x] `tests/e2e/random.test.mjs` の代わりに `tests/e2e/fuzz.test.mjs`（20 秒、種は毎回変える）。開いている Issue（#15〜#17、#20）で 4 回に 1 回ほど落ちるが、field_plan の直しを公開まで止めているので、除けずに入れた
- [x] `tests/random/`、`tests/compare-core.test.mjs` を消す（field_plan 233651a）
- [x] field_plan の文書と決まりを直す（AGENTS.md、development.md、jev-runs.md、ui-brushup.md、decisions.md、perf-check.md）
- [x] 通しテストのコメントは、日付と経緯を残し、パスを外す
- [x] グローバルの `CLAUDE.md` の TypeSafe のキーの決まりを、field_plan の `tests/detour/` の `scenario`・`chaos` を名指しする形に直す（2026-12-16。本人の OK を得て直した）
- [x] detour-test 側: `trials/field_plan/` を片付ける。経過の記録は `docs/report-2026-12-15-field_plan-trial-log.md`、結果は `docs/report-2026-12-16-field_plan-trials.md` に移し、部品と `bombadil/serve.mjs` は消した。手元の `runs/` はごみ箱へ

### 段 3: 出力の言語の切り替え（D）

- [x] 出力の文（`src/` の表示、指摘の説明、表の見出し、誤りの文）を、言語ごとの文の一覧（`src/messages/en.mjs`、`ja.mjs`。名前で引く）に出す。一覧に出すか、その場に 2 つの言語を並べるかは、一覧に決めた（2026-12-16）
- [x] 切り替えの方法と既定を決めて入れる。`--lang` ＞ 環境変数 `DETOUR_LANG` ＞ OS の言語（ja で始まれば ja、ほかは en）（2026-12-16）
- [x] 記録の中の文の扱いを決める。指摘の説明は流したときの言語で残す。再生は指摘の種類で比べるので、言語が違う記録も読める。下見の押し損ねのわけは、言語によらない名前で数え、表示のときに文にする
- [x] Jev への問いの文は英語のまま変えない（出力の言語とは分ける）
- [x] テストを両方の言語で通す。テストは `test/setup-ja.mjs` で日本語に決めて流し、英語は `test/i18n.test.mjs` で確かめる（`DETOUR_LANG=en` でも全部通る）。使っていない `src/compare-core.mjs` は消した

### 段 4: 文書を書き直す（A）

- [x] README.md を、今のコードの説明（できること、入れ方、送るもの、使い方、部品の決まり、確かめの一覧、できないこと）だけにする。経過（済んだもの、これまでの手当て、画面の作りの確かめの結果、field_plan での `fuzz` の結果）は `docs/history.md` に移した（2026-12-16）
- [x] `docs/getting-started.md` を、field_plan の部品（field_plan のリポジトリにあるもの）を例にして書き直す。一通り試す章は field_plan（DB もサーバーも立てずに流せる）、時間と費用の目安は field_plan で計った値にした。Grocy で計った値と分かったことは外した
- [x] 圃場の場所・面積・時期など、作り物のデータでない field_plan の情報を書かない（文書とコードを、地名・面積・農園の名前で探して、ないことを確かめた）
- [x] 文書の中の出力の例を、段 3 のあとの出力に合わせる（field_plan で `verify fit`・`verify goals`・`verify faults`・`replay`・`fuzz` を流し直し、`scenario` の例は基準の記録から今の報告の部品で作り直した）

### 段 5: 英語の README（C）

- [x] README.md を README.ja.md にする（2026-12-17）
- [x] 英語の README.md を作る（段 4 の README.ja.md を訳す）（2026-12-17）
- [x] 2 つの README が互いを指す（2026-12-17）
- [x] `docs/getting-started.md` も英語にし、日本語を `docs/getting-started.ja.md` にする（2026-12-17）

### 段 6: 公開（E の後半）

- [x] 公開の前に、履歴と中身を洗う: キーや個人の情報がないか、手元のパス（`C:/Users/...`）が残っていないか、`runs/` が入っていないか（コミットのメールは GitHub の noreply だけ。2026-12-16 に確かめた）。履歴は残して公開する（Actual の差分は `THIRD_PARTY_NOTICES.md` で表示する）（2026-12-17）
- [x] GitHub のリポジトリを公開にする（2026-12-17）
- [x] npm のアカウントと 2 段階認証を用意し、`npm publish` する（2026-12-17、0.1.0）
- [x] field_plan の部品を、パスか git の URL から、npm の版に替える（2026-12-17）
- [x] `docs/getting-started.md` の 3 章（field_plan で一通り試す）を、公開した npm の版で、まっさらなフォルダーから流して確かめる（段 4 では、手元の detour-test を指す field_plan で確かめた。2026-12-17 に確かめた）
- [x] （決めたら）Linux・Mac の CI（2026-12-17。GitHub Actions の `ubuntu-latest`・`macos-latest`）

## 進捗の記録

| 日付 | 段 | 中身 |
|---|---|---|
| 2026-12-16 | 0 | 順序、公開、MIT、npm の名前 `detour-test`、TypeSafe の利用条件の扱い、B の範囲を決めた |
| 2026-12-16 | 1 | Actual のコードを含む差分と Actual の不具合の仕込みを外し（6dd97ed）、`THIRD_PARTY_NOTICES.md` を置いた。履歴は残して公開すると決めた |
| 2026-12-16 | 1 | 入口（`src/index.mjs`、7 つ）を作り、`trials/` の部品を入口から読む形にした |
| 2026-12-16 | 1 | `LICENSE`（MIT、yonhon）を置き、`THIRD_PARTY_NOTICES.md` を英語だけにした |
| 2026-12-16 | 1 | `bin`・`files`・`engines`（`>=24`）・`peerDependencies` を整え、`trials/` の固定のパスをなくし、`npm pack` で固めたものが別のフォルダーで動くのを確かめた |
| 2026-12-16 | 1 | 最初の試し `trials/actual/trial.cjs` を外した。段 1 を終えた |
| 2026-12-16 | 2 | 段 2 の作り（置き場所、通しテストの fuzz、目的、記録の移し先）を決め、始めた |
| 2026-12-16 | 2 | field_plan に `tests/detour/` を入れ、`tests/random/` を置き換えた（field_plan 233651a）。基準を取り、field_plan の不具合を Issue にした（#15 に追記、#20）。`trials/field_plan/` を片付けた |
| 2026-12-16 | 2 | グローバルの CLAUDE.md のキーの決まりを直し、段 2 を終えた |
| 2026-12-16 | 3 | 出力を英語と日本語で切り替えられるようにした（`--lang`、`DETOUR_LANG`、OS の言語）。field_plan の `verify goals` を英語で流して確かめた。段 3 を終えた |
| 2026-12-16 | 4 | README.md を今のコードの説明だけにし、経過を `docs/history.md` に移した。`docs/getting-started.md` を field_plan を例に書き直した。段 4 を終えた |
| 2026-12-16 | 4 | 指摘の分類の名前を「壊れ」から「異常」に替えた（仕込むものは「不具合」）。日付つきの文書は当時の言葉のまま。README の書き出しを、不具合を見つける道具として書き直し、できることの表を「アプリを試す」と「流す前に確かめる」に分けた |
| 2026-12-17 | 5 | README とガイドを英語にし、日本語を `.ja.md` にした。英語の出力の「異常」を anomaly、「記録だけ」を Notes にそろえ、英語の出力に混じっていた全角のかっこと読点を直した。ガイドの出力の例は、field_plan で `--lang en` を付けて流し直したもの（`fuzz` の例だけは、異常に当たった前の回を英語の形にしたもの）。段 5 を終えた |
| 2026-12-17 | 6 の前 | `AGENTS.md`・`CLAUDE.md`・`docs/decisions.md` を英語で作り、公開のあとも続く決めを `docs/decisions.md` に移した |
| 2026-12-17 | 6 の前 | `trials/` を git から外し、手元にだけ置く形にした（`.gitignore`）。記録はコミット 49be8ff で読める |
| 2026-12-17 | 6 の前 | mizchi/mutator（0.5.7、field_plan と同じ）を `mutation/` に入れ、`src/report.mjs`（510 件）、`src/replay.mjs`（274 件、等価 4 件）、`src/survey.mjs`（373 件、等価 1 件）、`src/judge-check.mjs`（136 件）、`src/fault-check.mjs`（68 件）、`src/cli.mjs`（195 件）、`src/invariants.mjs` の報告の計算（286 件、等価 2 件）の変異をすべてテストが気づくようにした。決まりは `AGENTS.md` の Checks、記録は `docs/mutation-runs.md` |
| 2026-12-17 | 6 | 全 120 コミットを洗った。キー、トークン、noreply 以外のメール、`runs/`、圃場の場所はなかった。消した `trials/` の古い 10 コミットに手元のパス（`C:/Users/<ユーザー名>/...`）が残るが、ユーザー名とフォルダーの並びだけなので、履歴は書き換えずに公開すると決めた。今の版にはない。npm に載るのは `LICENSE`、README 2 つ、`detour.mjs`、`src/` の 36 ファイル（137 kB）。`package.json` に `description`、`keywords`、`repository` などを足した（`private` は npm に出すときに外す） |
| 2026-12-17 | 6 | GitHub のリポジトリ（yonhon/detour-test）を公開にし、説明を `package.json` の `description` とそろえた |
| 2026-12-17 | 6 | npm に 0.1.0 を出した（36 ファイル、137.6 kB）。まっさらなフォルダーに npm から入れ、`npx detour` と `import "detour-test"` が動くのを確かめた。処理の間に npm が置いた仮の版 `0.0.0-stage` が、版の一覧に残っている。引数なしの `detour` は、使い方の誤りなのに Node のスタックをそのまま出す |
| 2026-12-17 | 6 | field_plan の `tests/detour/` を npm の 0.1.0 に替えた（field_plan 6a28660）。npm が peer の playwright-core 1.66.0 も入れる。field_plan の通しテストと `verify goals` は通った。Jev の基準は、0.1.0 までの変更が Jev に見せるものと手の選び方に触れていないので取り直さず、field_plan の決まりを「Jev に見せるものか選び方が変わる版で取り直す」に直した |
| 2026-12-17 | 6 | ガイドの 3 章を、GitHub から取ったまっさらな field_plan（6a28660）と npm の 0.1.0 で流した。3.2〜3.8 はどれもガイドのとおりに動いた（下見 59 秒、目的の判定 143 秒で指摘なし、Jev は g1・g4 とも届いて $0.0038、再生は記録どおり 1/1、返事の時期 80 秒で異常なし、fuzz は同じ field_plan の不具合（元に戻せませんでした）に当たって 358 秒、感度は 5 つとも指摘）。直したのは文書の 3 か所: npm が peer の playwright-core を入れるので 3.1 の別に入れる手順を消した、3.6 の時間が縮めるものしだいで 6 分かかったこと、3.7 は field_plan では道筋を流すが止める問い合わせがないこと |
| 2026-12-17 | 6 | 0.1.1 を出す準備: `detour --help` と、使い方の誤りをスタックなしの 1 行で止める直し（d063f37）、README の `--help` の説明を入れる。Linux・Mac の CI は、0.1.1 のあとに足すと決めた |
| 2026-12-17 | 6 | npm に 0.1.1 を出した（`detour --help` と使い方の誤りの直し）。GitHub Actions で、Linux と macOS の `npm test` を push と PR のたびに流すようにした。初回は両方とも 198 件すべて通り、skipped 0（Linux 3 分、macOS 5 分）。段 6 を終えた |
| 2026-12-17 | 6 | GitHub に v0.1.1 のタグとリリースを出した（npm の 0.1.1 を作った 5fa1c56）。これからは npm の版ごとに、同じ版の GitHub のリリースも出す（`docs/decisions.md`） |
| 2026-12-18 | 6 のあと | 0.2.0 を出す準備: Jev を長期サポートのモデル jev-1.16.0 に固定した（a305ad2。1.14 は廃止の予告が出る）。field_plan の部品で 3 本の基準を取り直し、field_plan の `docs/jev-runs.md` に書いた。Jev の振る舞いが変わる変更は、公開の前にここで基準を取る決まりにした。前の版と結果を比べられなくなるので、0.1.2 でなく 0.2.0 にする |
| 2026-12-18 | 6 のあと | npm に 0.2.0 を出し、GitHub に v0.2.0 のタグとリリースを出した（npm の 0.2.0 を作った 07585b5） |
| 2026-12-20 | 6 のあと | 0.2.1 を出す準備: 木に出ない部品（`<optgroup>` の中の項目）をページが数えると部品の順番がずれ、同じ名前の別の選ぶ欄の項目を押していたのを直した（67e4069）。Jev に見せるもの・手の選び方・モデルは変わらないので、基準は取り直していない。field_plan の g5 は、直した版で 3 本を 3 回ずつ流した（見回しあり 3 / 3、見回しなし 3 / 3、chaos 2 / 3。基準はどれも 0 / 3）。結果の比べ方は変わらないので 0.2.1 にする |
| 2026-12-20 | 6 のあと | npm に 0.2.1 を出し、GitHub に v0.2.1 のタグとリリースを出した（npm の 0.2.1 を作った 002523a） |
| 2026-12-21 | 6 のあと | 0.3.0 を出す準備: Jev が HTTP 402（クレジット切れ）で止まったらそう知らせ、記録を回ごとに書く（#2、2973c94）。流している間にアプリの版が変わったら知らせる（#1、4c2f8c2）。2 つの記録を目的と目印ごとに比べる `compare`（#3、4a61d06）。止まった試しの残りだけを流す `--resume`（#2、3976194）。Jev に見せるもの・手の選び方・回の並び・モデルは変わらないので、基準は取り直していない。0.2.1 の記録も読め、結果も比べられる。コマンドが増えたので 0.3.0 にする |
| 2026-12-21 | 6 のあと | npm に 0.3.0 を出し、GitHub に v0.3.0 のタグとリリースを出した（npm の 0.3.0 を作った 8ea0a89） |
| 2026-12-23 | 6 のあと | 0.4.0 を出す準備: 長いテストを 1 件ずつのファイルに分けた（e3c2a46。`npm test` 160 秒 → 約 96 秒）。`scenario`・`chaos`・`replay` は、手で始まった通信の終わりを待ち、画面が同じなら 2 度目の待ちを省く（834c876）。`--jobs` で回を同時に流す（57adf32）。README の冒頭に、本番や実際に使っているデータで流さない注意を足した。Jev に見せるものが変わりうるので、field_plan の基準を 57adf32 で取り直した（見回しあり 42 / 42、見回しなし 32 / 42、chaos 31 / 42。`--jobs 4` で 1 つ 2〜5 分）。そのあとの変更は、テストの後片付け、文書、版の番号だけ |
| 2026-12-23 | 6 のあと | npm に 0.4.0 を出し、GitHub に v0.4.0 のタグとリリースを出した（npm の 0.4.0 を作った 3e1a3dd） |
| 2026-12-23 | 6 のあと | 閉じた `<select>` の `<optgroup>` の中の項目も Jev に示し、対象が 1 問に入りきらない（254 個を超える）ときは、組を選ばせてからその中の対象を選ばせる（874479a、3b22ab6。0.5.0 に入れた）。Jev に見せるものが変わるので、field_plan の基準を 874479a で取り直した（見回しあり 42 / 42、見回しなし 42 / 42、chaos 33 / 42。見回しなしが 32 から上がったのは、同じ日のアプリの直し 3 つも合わせたもの） |
| 2026-12-24 | 6 のあと | 0.5.0 を出す準備: 0.4.0 からの変更は、上の行の 2 つ（874479a、3b22ab6）。3b22ab6 は対象が 254 個を超える画面だけに効き、874479a で取った field_plan の基準に超えた手はないので、取り直していない（field_plan の `docs/jev-runs.md` に書き添えた）。そのあとの変更は、文書、版の番号、CI だけ。macOS の CI をやめ、「はじめに」の確かめた OS から macOS を外した（`docs/decisions.md`） |
| 2026-12-24 | 6 のあと | npm に 0.5.0 を出し、GitHub に v0.5.0 のタグとリリースを出した（npm の 0.5.0 を作った be4ff61） |
| 2026-12-24 | 6 のあと | 0.5.1 を出す準備: 手がデータをその回で一度見たものに戻したとき（アプリの「元に戻す」を押したなど）は、次にデータが変わるまで元に戻すの確かめをしない（5a37e8c、8530728）。field_plan の `fuzz` で出た誤った `undo-wrong` の記録を流し直すと、0.5.0 では出て、8530728 では出ない。寄り道の選び方が変わるので、field_plan の chaos の基準を 8530728 で取り直した（32 / 42。前の基準 33 / 42 とぶれの内、異常なし）。寄り道をしない `scenario` の手の選び方は変わらないので、見回しありとなしの基準は 874479a のものを使う。そのあとの変更は、文書と版の番号だけ |
| 2026-12-25 | 6 のあと | npm に 0.5.1 を出し、GitHub に v0.5.1 のタグとリリースを出した（npm の 0.5.1 を作った bb05ba2） |
