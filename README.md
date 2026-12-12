# detour-test

AI（TypeSafe の Jev）に、画面だけを見てアプリを操作させ、目的に届くまでの迷い方（寄り道、効かない操作、行き詰まり）から、UI の分かりにくさを見るテストの道具。寄り道を混ぜて動かすことで、複数の機能をまたいで動かしたときに壊れないかも見る。

非公開で始めた試し（2026-12-12）。まだ使える形ではない。

## 名前

動物の認知の研究の detour task（ごほうびを透明な壁の向こうに置き、まっすぐ行けないときに回り道できるかを見る）に倣った。向こうは壁を固定して動物の力を測り、こちらは被験者（Jev）を固定して壁（UI）の分かりにくさを測る。

- [Kabadayi, Bobrowicz & Osvath 2018, The detour paradigm in animal cognition (Animal Cognition)](https://link.springer.com/doi/10.1007/s10071-017-1152-0)

## 中身

- `src/compare-core.mjs`、`src/jev.mjs`: field_plan（`yonhon/field_plan` の c8008b1）の `tests/random/` から写した、動かし手（決まり、Jev、でたらめ）を比べる部品と、Jev の呼び出し。コメントは field_plan の文書を指したまま。
- `src/args.mjs`: 同じく `tests/random/tools.mjs` の `parseArgs`。
- `src/screen.mjs`: 画面を、要素の表（役割、名前、状態、できる操作）・画面の文（6000 字まで）・通知（status / alert / log）に分けて読む。窓が開いていれば窓の中だけ。画面のハッシュ（パスと木）も作る。
- `src/decide.mjs`: Jev に 2 段で尋ねる。1 問目は操作（tap、type、submit、Escape、Enter）と終わりの答え（done、failed、blocked）、2 問目はその対象と `none`。目的と直前の操作（10 件）は問いの文にも入れる。
- `src/report.mjs`: 結果のまとめ。1 回ごとの行、結果の分け方、動かし手（Jev、でたらめ）の並べ表と読み方、lostness。
- `test/`: 上の部品のテスト（Jev は呼ばない。`jev.test.mjs` は偽の fetch を使う）。`compare-core.test.mjs` は field_plan の `tests/compare-core.test.mjs`。
- `trials/actual/`: Actual Budget の作り物の家計簿での試し。`trial.mjs` が今の作り。`trial.cjs` は最初の試し（候補を 1 問に並べ、木をそのまま渡した。`third_party/jev-trial` から写した）。

`src/screen.mjs` と `src/decide.mjs` の作りは、e2e-inc/e2e（Apache-2.0）の `@e2e-dev/decision` に倣った。コードは写していない。e2e と違い、done の確かめ直しや、変化がないときの打ち切りで迷いを吸い込まない。迷いは数えて残す。

e2e から取り入れたものと、その前後の結果は `docs/report-2026-12-12-e2e-ideas.md` にまとめた。

## これからの予定

1. ~~画面の読み取りを、要素の表・画面の文・通知に分けて全部渡す。~~（2026-12-12）
2. ~~問いを 2 段（操作の種類、その対象と `none`）にする。~~（2026-12-12）
3. ~~画面のハッシュで、変化なしと行き詰まりを見る。~~（2026-12-12）
4. ~~Actual の g1〜g5 で、最初の試しと比べる。~~（2026-12-12。`trials/actual/README.md` の「結果 2」）
5. ~~確かめの感度: 読めない所を直すと迷いが消えるか。~~（2026-12-12。Actual の g4・g5 を直す差分で、3 回とも行き詰まり → 3 回とも届いた。「結果 3」）
6. ~~tap の説明から「field」を外す（e2e の測った注意）。~~（2026-12-12。差は出ず、外したままにした。「結果 4」）
7. ~~失敗の分け方: Jev の都合で止まった回を、迷いに数えない。~~（2026-12-12。`src/jev.mjs` の `JevError` の kind: unreachable、rejected、refused、invalid）
8. ~~でたらめの動かし手と並べる。~~（2026-12-12。`--drivers jev,random`。`src/report.mjs`。`trials/actual/README.md` の「結果 5」）
9. ~~lostness（Smith 1996）を物差しに足す。~~（2026-12-12。並べ表の「lostness（届いた回）」。g2 の判定の誤りも見つかり、読み取りを直した。「結果 6」）

## テスト

```
node --test "test/*.test.mjs"
```

Jev を呼ぶときは `TYPESAFE_API_KEY` が要る（キーはリポジトリに置かない）。
