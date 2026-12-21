// コマンド（detour.mjs）を本当に起動し、使い方の一覧と使い方の誤りの出し方を確かめる（README.ja.md の「動かし方」）
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const DETOUR = fileURLToPath(new URL("../detour.mjs", import.meta.url));
const detour = (...args) => spawnSync(process.execPath, [DETOUR, ...args], { encoding: "utf8", env: { ...process.env, DETOUR_LANG: "" } });

test("引数なしは、使い方の一覧を標準エラーに出し、終了コード 2", () => {
  const got = detour("--lang", "en");
  assert.equal(got.status, 2);
  assert.equal(got.stdout, "");
  assert.match(got.stderr, /^Usage: detour <command> --app <app\.mjs> \[options\]\n/);
  assert.match(got.stderr, /getting-started\.md\n$/);
});

test("--help は、使い方の一覧を標準出力に出し、終了コード 0", () => {
  const got = detour("--help", "--lang", "ja");
  assert.equal(got.status, 0);
  assert.equal(got.stderr, "");
  assert.match(got.stdout, /^使い方: detour <コマンド>/);
  assert.match(got.stdout, /getting-started\.ja\.md\n$/);
});

test("使い方の誤りは、スタックなしの 1 行で、終了コード 2", () => {
  const cases = [
    [["trail", "--app", "a.mjs", "--lang", "en"], "Choose a command: verify, scenario, chaos, fuzz, replay, compare (detour scenario --app <app.mjs>)"],
    [["compare", "a.json", "--lang", "en"], "compare takes two records (runs/*.json): the baseline, then the new one"],
    [["scenario", "--lang", "en"], "Pass the app to test with --app (the path of its app.mjs, or a folder name under trials/)"],
    [["scenario", "--lang", "fr"], "--lang: en or ja (got fr) / en か ja を選んでください（fr）"],
    [["scenario", "--lang"], "--lang needs en or ja / --lang には en か ja を渡してください"],
  ];
  for (const [args, line] of cases) {
    const got = detour(...args);
    assert.equal(got.status, 2, args.join(" "));
    assert.equal(got.stderr, `${line}\n`, args.join(" "));
  }
  const missing = detour("fuzz", "--app", "no-such/app.mjs", "--lang", "en");
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /^No app adapter at .*app\.mjs \(pass the path of app\.mjs to --app; .*\)\n$/);
});

test("アプリの部品の誤り（ここでは既定の書き出しのないファイル）は、使い方の誤りと違い、スタックを残す", () => {
  const got = detour("fuzz", "--app", fileURLToPath(new URL("../src/random.mjs", import.meta.url)), "--lang", "en");
  assert.equal(got.status, 1);
  assert.match(got.stderr, /\n\s+at /);
});

test("compare は --app なしで 2 つの記録を比べ、scenario・chaos の記録でなければ 1 行で止まる", () => {
  const dir = mkdtempSync(join(tmpdir(), "detour-entry-"));
  const record = (name, value) => {
    const path = join(dir, name);
    writeFileSync(path, JSON.stringify(value));
    return path;
  };
  const runs = record("a.json", [{ driver: "jev", goal: "g1", run: 1, result: "reached", steps: [] }]);
  const got = detour("compare", runs, runs, "--lang", "en");
  assert.equal(got.status, 0);
  assert.match(got.stdout, /^Baseline: a\.json /);
  assert.match(got.stdout, /\| g1 \| Jev \| 1\/1 → 1\/1 \|/);
  const timing = record("timing.json", { app: {}, results: [] });
  const bad = detour("compare", runs, timing, "--lang", "en");
  assert.equal(bad.status, 2);
  assert.equal(bad.stderr, `Not a scenario or chaos record: ${timing}\n`);
});
