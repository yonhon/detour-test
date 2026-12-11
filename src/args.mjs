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
