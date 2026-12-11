# detour-test

AI（TypeSafe の Jev）に、画面だけを見てアプリを操作させ、目的に届くまでの迷い方（寄り道、効かない操作、行き詰まり）から、UI の分かりにくさを見るテストの道具。寄り道を混ぜて動かすことで、複数の機能をまたいで動かしたときに壊れないかも見る。

非公開で始めた試し（2026-12-12）。まだ使える形ではない。

## 名前

動物の認知の研究の detour task（ごほうびを透明な壁の向こうに置き、まっすぐ行けないときに回り道できるかを見る）に倣った。向こうは壁を固定して動物の力を測り、こちらは被験者（Jev）を固定して壁（UI）の分かりにくさを測る。

- [Kabadayi, Bobrowicz & Osvath 2018, The detour paradigm in animal cognition (Animal Cognition)](https://link.springer.com/doi/10.1007/s10071-017-1152-0)

## 中身

- `src/compare-core.mjs`、`src/jev.mjs`: field_plan（`yonhon/field_plan` の c8008b1）の `tests/random/` から写した、動かし手（決まり、Jev、でたらめ）を比べる部品と、Jev の呼び出し。コメントは field_plan の文書を指したまま。
- `src/args.mjs`: 同じく `tests/random/tools.mjs` の `parseArgs`。
- `test/compare-core.test.mjs`: 上の部品のテスト（field_plan の `tests/compare-core.test.mjs`）。
- `trials/actual/`: Actual Budget の作り物の家計簿で、読み上げの木だけから候補を作って Jev に操作させた試し（`third_party/jev-trial` から写した）。

## これからの予定

1. 画面の読み取りを、要素の表・画面の文・通知に分けて全部渡す。
2. 問いを 2 段（操作の種類、その対象と `none`）にする。
3. 画面のハッシュで、変化なしと行き詰まりを見る。
4. Actual の g1〜g5 で、試しと比べる。

## テスト

```
node --test "test/*.test.mjs"
```

Jev を呼ぶときは `TYPESAFE_API_KEY` が要る（キーはリポジトリに置かない）。
