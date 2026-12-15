// 前のコマンド。node detour.mjs verify faults --app actual と同じ（本体は src/run-*.mjs。README.md の「動かし方」）
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../../detour.mjs", import.meta.url));
const r = spawnSync(process.execPath, [cli, "verify", "faults", "--app", "actual", ...process.argv.slice(2)], { stdio: "inherit" });
process.exitCode = r.status ?? 1;
