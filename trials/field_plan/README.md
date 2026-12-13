# field_plan

3 つ目に試すアプリ。畑の計画と作業の記録（field_plan。本人のアプリで、もとの試しの道具はここで作っていた）。
detour を field_plan の中の試し（`tests/random/` の乱数の操作と Jev の比べ）に代えられるかを見るために足した。
段 1 は、道具を直さずに下見と目的の判定が通るか。Jev は呼ばない。

## 動かし方

field_plan のリポジトリが `C:/Users/kyonh/Project/field_plan` にあること（ほかの所なら環境変数 `FIELD_PLAN`）。
field_plan のリポジトリは変えない。

```
node detour.mjs survey --app trials/field_plan/app.mjs
node detour.mjs check-goals --app trials/field_plan/app.mjs
```

- `app.mjs` が、field_plan の `app/` を小さなサーバーで配り、ローカルの保存（`?local=1&strict=1`）で開く。データは
  ブラウザーの localStorage（`field_plan_local`）にあり、DB にはつながない。`strict` は、保存の遅れと外部キー（親より先に
  子の行を書けない）をまねる。
- 始めのデータは、field_plan のテストの作り物（`tests/random/record-model.mjs` の `recordSeed`。圃場 1、区画 A、畝 2 本、
  試験菜の作付 2、農薬「試験乳剤」1 剤、記録 0 件）。field_plan のテストの部品を読み込むので、field_plan の側で形が変わると
  ここも直す。
- 画面の外への通信（Supabase、天気、フォントなど）は、どれも止める。Service Worker は入れない。
- データの写し（`snapshot`）は localStorage の中身の表。元に戻すは Ctrl+Z、やり直すは Ctrl+Y。

## 目的

| 目的 | 文（Jev に渡す） | 判定（データで見る） |
|---|---|---|
| g1 | 畝1 の試験菜で、2026年11月9日に除草をした。その作業の記録（実績）を入れてください。 | 除草・11/09・対象が畝1 の作付だけ |
| g2 | 畝2 の試験菜に、2026年11月16日に農薬「試験乳剤」で防除をした。… | 防除・11/16・畝2 だけ・試験乳剤を使った |
| g3 | 畝1 の試験菜の収穫を、2026年11月20日にすべて終えた。… | 収穫・11/20・畝1 だけ・収穫の計画につなぎ、この日で終わり |
| g4 | 区画 A の右端に、試験菜を植える畝を 1 本足してください。 | 畝が 3 本になり、足した畝に試験菜の作付がある |

判定の読み方は、field_plan のテストの `recordLayout` を使う。手順の部品の選び方は `tests/random/tools.mjs` に合わせた。

## 段 1 の結果（2026-12-13、field_plan c8008b1）

- 道具（`src/`）の直しは要らなかった。`app.mjs` と `goals.mjs` を書いただけで、下見と判定の確かめが通った。
- **判定の確かめ**: 4 目的とも指摘なし（最初の画面で false、届く手順で true、惜しい手順 13 個がどれも false）。
  書く途中で、確かめの手順の誤りが 1 つ（収穫はボタンではなく「ほか…」の選びにある）。判定の誤りはなかった。
- **下見**（75 手、2 分 45 秒）: 画面 22 種類、押し損ね 0、名前のない部品 0、外しすぎ 0、例外とコンソールのエラー 0。
  値が欄に合わなかった手 12（品目の選びに日付を入れるなど。でたらめに値を選ぶので起きる）。ブラウザーの窓
  （`window.prompt` など）は、この下見では出なかった。

## 段 2: Jev とでたらめ（2026-12-13、field_plan c8008b1）

`node detour.mjs trial --app trials/field_plan/app.mjs --drivers jev,random --runs 1 --steps 25` を 2 回（1 回 7〜10 分、
Jev は 1 回 $0.012〜0.014）。記録の目的は手数が多いので、手の上限を 25 にした。

### 道具の穴（直した）

1 回目、g3 で Jev が窓の後ろの `<select>` の項目を選び、5 秒待って押し損ねた。field_plan の窓は `showModal()` で開く
本物のモーダルで、後ろは inert になるが `[inert]` の印は付かない。道具は `[inert]` があるときしか窓の中だけを読まなかったので、
後ろの画面まで読んでいた。後ろの部品の多くは当たり判定で外れていたが、ページがスクロールする画面では、窓を「画面に張り付いた
見出し」と取り違え、後ろの部品を押せるとみていた（大きさ 0 の `<option>` と、その `<select>`）。`dialog:modal` も窓と
みるように直した（`src/screen.mjs` の `readScreen`）。作り物のページ `select-under-modal` を足した（29 のうち 23 が通る）。
1 回目の結果（g1 だけ Jev が届いた）は、後ろの画面も見えていたときのもの。

### 結果（直したあとの 2 回目。1 回目も道筋は同じ）

| 目的 | Jev | でたらめ | 止まった所 |
|---|---|---|---|
| g1 除草 | 1 回目 届く（5 手）、2 回目 届かない | 届かない | 2 回目は、畝 1 の代わりに「試験菜 0 / 2 本」のチェックボックス（品目の畝を全部選ぶ）を押し、両方の畝の記録にした。「実績を入力しました」のあと done（届く前の done） |
| g2 防除 | 2 回とも failed（8 手） | 届かない | 農薬を選んだあと、作物名のボタン（「試験菜」）を押さずに保存し、「…試験菜の作物名と使い方・適用病害虫を選んでください」の知らせで諦めた。窓には別の「使い方」（散布、土壌混和…）の選びがある |
| g3 収穫 | 2 回とも届かない（failed か行き詰まり） | 届かない | 2 回とも日程のタブの「＋ 作業を入力」から入った。窓は「工程の計画」で開き、「実績」に切り替えずに「＋ 作業を追加」で計画の作業を足した |
| g4 畝を足す | 2 回とも行き詰まり | 届かない | 2 回とも圃場図の「✎ 図を編集」に入り、「図の編集中です…」の知らせの OK と「＋ 入力する」をくり返した。畝を足す欄のある日程のタブには行かなかった |

- でたらめは 8 回とも届かず、壊れも例外もなかった。記録だけは、止めた外への通信（天気、フォント）のコンソールのエラーと、
  `version.json` の 404（配っていない）。
- field_plan の中の比べ（`docs/jev-runs.md`、基準は 3 つの比べとも 18 本中 18 本）とは、同じ物差しではない。あちらは
  要約の文と操作の候補を渡し、目的の画面から始める。こちらは画面そのものを渡し、最初の画面（圃場図）から始めるので、
  画面の行き方（どのタブに何があるか）と、窓の中の部品の読み取りまで含む。止まった 3 つは、どれもあちらでは測れない所。
- 止まった所はアプリの分かりにくさの手がかりで、field_plan は変えていない。1 回ずつなので、回数を増やして揃うかは見ていない。

## 段 3: 返事の時期の確かめ（2026-12-13、field_plan c8008b1、手元の Supabase）

```
cd <field_plan> && bun x supabase start
DETOUR_FIELD_PLAN_DB=local-supabase node detour.mjs check-goals --app trials/field_plan/app.mjs
DETOUR_FIELD_PLAN_DB=local-supabase node detour.mjs check-timing --app trials/field_plan/app.mjs <記録.json> --all --drivers jev
cd <field_plan> && bun x supabase stop
```

- `DETOUR_FIELD_PLAN_DB=local-supabase` のとき、`store.mjs` が field_plan の手元の Supabase（本番の DB ではない）を使う。
  回ごとに field_plan の通しテストの部品（`tests/e2e/db.mjs` の `prepare`・`seed`）で field と diary の表を入れ替え、試しの
  ユーザーでログインして開く。データの写しと判定は DB を読む（`saved`）。判定の確かめは、このモードでも 4 目的とも指摘なし。
- **道具の穴（直した）**: 返事を止める仕組みは、画面と同じ出どころの問い合わせしか止めなかった。field_plan の Supabase は
  別のポート（55321）なので、何も止まらない。アプリの部品に `apiOrigins()`（API の出どころの並び）を足し、`check-timing` は
  それへの問い合わせも止めて数えるようにした。作り物のアプリで、API を別の出どころに置いても同じ 4 つを指摘するテストを足した。
- Jev はほとんど届かなかったので、`--all` で届かなかった回の道筋も使った（段 2 の 2 回目の 4 回と、1 回目の g1 の届いた回。
  `runs/jev-for-timing-2026-12-13.json`）。5 つの道筋で 6 分。

| 道筋 | 試した形 | 結果 |
|---|---|---|
| g1（届いた回、5 手） | 待つ間にもう一度押す、待つ間に戻る | 指摘なし。保存を待つ間、保存のボタンは押せない |
| g1（届かなかった回、12 手） | 返事を入力のあとに渡す、もう一度押す 2、戻る 2 | 指摘なし |
| g2（7 手） | 返事を入力のあとに渡す | 指摘なし（保存は断られる道筋で、書く手がない） |
| g3（10 手） | もう一度押す、戻る | **戻るで例外**（下） |
| g4（7 手） | 当てはまる手なし | 書く手がない |

### 見つけた field_plan の不具合

g3 の道筋で、Jev は日程の画面の「＋ 作業を入力」から区画の作業を足し、種類を選ばず（既定の心土破砕）、終了日だけ入れて保存した。
保存を待つ間に戻ると、圃場図を描くところで `TypeError: Cannot read properties of null (reading 'split')`（`schedule-view.js` の
`formatDay`。`formatRange` ← `weekItem` ← `renderWeek` ← `renderOverview`）。

返事の時期の壊れではない。返事を止めずに保存して読み直しても、同じ例外が出る。開始日が空で終了日だけの区画の作業を保存でき
（工程の計画の窓は「⚠ 日付の入っていない作業が 1 件あります。」と出すが保存は通す。DB の行は `plan_start` が null）、終了日が
今日より前で実績がないので「遅れている作業」に入り、日付を書くところで落ちる。その行がある間は、日程と圃場図を開くたびに落ちる。
止めずに保存して圃場図へ移っただけでは出なかった（描き直す時期の違いと見ている）。check-timing は、戻ったあとの描き直しで拾った。

field_plan は変えていない。field_plan の Issue 15 にした。直し方（開始日のない作業を保存させないか、一覧が開始日のない作業に耐えるか）は field_plan の側で決める。

## 段 4: Bombadil と比べる（2026-12-13、field_plan c8008b1）

Grocy と同じく、Bombadil（`antithesishq/bombadil:0.8.1`）を標準の条件（拾われない例外、処理されない Promise の拒否、コンソールの
エラー、HTTP のエラー）で 10 分ずつ流し、detour のでたらめと比べた。データはローカルの保存（作り物の `recordSeed`）。

```
# 初めのデータ（seed.json）と bombadil/serve.mjs を 1 つのフォルダー（<出力>）に置く
docker run -d --rm --name detour-field-plan --network detour-bombadil -v <field_plan>/app:/app:ro -v <出力>:/srv:ro node:24 node /srv/serve.mjs
docker run --rm --network container:detour-field-plan -v <出力>:/out antithesishq/bombadil:0.8.1 \
  browser test --headless --no-sandbox --time-limit 10m --output-path /out/fp1.bin http://localhost:8080/start
docker run --rm -v <出力>:/out antithesishq/bombadil:0.8.1 trace --json /out/fp1.bin > fp1.jsonl
python trials/grocy/bombadil/summary.py fp1.jsonl --hash
```

- `bombadil/serve.mjs` は、外へ出られない Docker のネットワーク（`detour-bombadil`）の中の node のコンテナで、field_plan の
  `app/` を読み取りだけで配る。`/start` が初めのデータを localStorage に入れて、ローカルの保存でアプリを開く。
- **localhost で開く**: 最初は `http://detour-field-plan:8080` で開き、10 分ずっと起動前の画面の見出しを押し続けた（15,097 手、
  画面 1 つ）。名前で開く http は安全な出どころ（secure context）ではなく、`crypto.randomUUID` がない。field_plan の
  `store.js` は読み込んだ直後にそれを呼ぶので、モジュールごと読み込めず、アプリが起動しない（本番は https、テストは
  127.0.0.1 なので起きない）。Bombadil を配り手のコンテナのネットワークの中で動かし（`--network container:`）、
  `http://localhost:8080` で開いた。Bombadil の画面は日本語のフォントがなく、文字は四角になる（押すのには響かない）。

| | 時間 | 手 | 回った画面（# の後ろ） | 見つけたもの |
|---|---|---|---|---|
| Bombadil 1 | 10 分 | 10,932 | 9 | 例外 1 種類（A） |
| Bombadil 2 | 10 分 | 11,289 | 9 | 例外 5 種類（A、B 2 つ、C、D。計 25 回） |
| detour のでたらめ | 段 2 の 8 回と、目的ごとに 3 回の 12 回（1 回目の 4 回は段 2 と同じ種） | 約 250 | — | なし（止めた外への通信のコンソールのエラーだけ） |

Bombadil の手は、押す 7 割、スクロール 2 割、戻る 700 回前後、打つ 200〜300 回（でたらめな Unicode の文字列）。

見つけた例外は、どれも入力の窓で書きかけのまま上のタブ（工程の計画、実績、収量と単価）を切り替える確かめ
（「捨てて切り替える」）の前後で起きた。

- **A**（`switchKind` で null の `kind`）: 切り替えの確かめが出ているときにブラウザーの「戻る」を押すと、閉じるときの確かめが
  上に重なり、「捨てて閉じる」のあとに残った「捨てて切り替える」を押すと起きる。人の速さ（1 手 0.6 秒）でも起きた。
  field_plan の Issue 16 にした。
- **B〜D**（`addDays` の Invalid time value、`fitChoices` の `draft.plantings is not iterable`、`onClick` の undefined の
  `has`）: 切り替えたあとに、前のタブのボタンを押して起きた。C の手順を人の速さでたどっても起きなかった。A と同じ形か、
  速く押したときだけ起きるのかは分けられていない。Issue 16 に添えた。

比べて分かったこと:

- **Grocy と逆で、field_plan では Bombadil だけが壊れを見つけた**。field_plan は 1 つのページの中で窓とタブを開き閉めする作りで、
  決まった値を打たなくても、押し方の順番（窓の上に窓、戻る）だけで壊れる。Bombadil は 10 分に 700 回ほど戻り、窓の重なりを
  何度も作った。detour のでたらめは 1 手 3〜4 秒で、20 回あまりの回で 250 手ほど。戻る手もあるが、回ごとに始めから開き直し、
  25 手までで止まるので、窓を重ねる所まで行きにくい。
- detour が field_plan で見つけたもの（段 2 の分かりにくさ、段 3 の開始日のない作業の例外）は、Bombadil では出なかった。
  開始日のない作業の例外は、日付の欄に日付を入れる必要があり、Bombadil の打つ値（でたらめな文字列）では入らない。
- 2 つのアプリで、役割の分け方は同じに見える。広く速く押して、押し方の順番だけで起きる壊れを拾うのは Bombadil。決まった値で
  起きる壊れ、返事の時期の壊れ、分かりにくさは detour。detour のでたらめは、壊れを探す役としては Bombadil に及ばない。

## これから

- 畝の幅を直すところは `window.prompt` で値を聞く。道具はブラウザーの窓を受け入れるだけで値を入れられないので、
  そこを通る目的は、今の道具では果たせない見込み。
