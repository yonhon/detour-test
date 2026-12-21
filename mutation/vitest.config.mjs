// Mutation testing（mizchi/mutator）で、計算のテストを Vitest で動かすための設定。
// Vitest と mutator は mutation/ にだけ入れる。root はリポジトリの直下。Vite のキャッシュも mutation/ の中に置く。
// 出力の言語は、npm test と同じく test/setup-ja.mjs で日本語に決める
import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  root: fileURLToPath(new URL("..", import.meta.url)),
  cacheDir: fileURLToPath(new URL("./node_modules/.vite", import.meta.url)),
  test: { include: ["test/report.test.mjs", "test/milestones.test.mjs", "test/replay.test.mjs", "test/resume.test.mjs", "test/survey.test.mjs", "test/judge-check.test.mjs", "test/fault-check.test.mjs", "test/cli.test.mjs", "test/invariants.test.mjs"], setupFiles: ["test/setup-ja.mjs"] },
});
