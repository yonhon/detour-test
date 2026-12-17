// 使い方の誤り（コマンドや引数の誤り）。detour.mjs は、これだけをスタックなしの 1 行で止める（README.ja.md の「動かし方」）
export class UsageError extends Error {}

// --seed 1 --steps 40 --verbose を { seed: "1", steps: "40", verbose: undefined } にする
export function parseArgs(argv) {
  return Object.fromEntries(
    argv
      .join(" ")
      .split("--")
      .filter(Boolean)
      .map((part) => part.trim().split(/\s+/))
  );
}
