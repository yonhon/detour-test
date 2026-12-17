// 入口（src/index.mjs、package.json の exports の "."）が、部品の書き手に出すものだけを出すか。手元の trials/ の部品が入口から読むか
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import * as entry from "detour-test";

test("入口は 7 つの関数だけを出す", () => {
  assert.deepEqual(Object.keys(entry).sort(), ["cancelCheck", "checkApp", "reloadCheck", "settle", "stateOf", "undoRedo", "watchPage"]);
  for (const value of Object.values(entry)) {
    assert.equal(typeof value, "function");
  }
});

test("入口のほかのファイルは、名前では読めない", async () => {
  await assert.rejects(import("detour-test/src/invariants.mjs"), { code: "ERR_PACKAGE_PATH_NOT_EXPORTED" });
});

// trials/ は git に入れず、手元にだけ置く（docs/decisions.md）。ない所（CI など）では確かめるものがないので、何もせずに通す。
// 飛ばす（skip）と、ブラウザーのテストが飛ばされていないかを skipped 0 で見る確かめと見分けられなくなる
test("trials/ の部品は、道具の中のファイルではなく入口から読む", () => {
  if (!existsSync("trials")) {
    return;
  }
  const offenders = [];
  for (const app of readdirSync("trials", { withFileTypes: true }).filter((d) => d.isDirectory())) {
    const dir = join("trials", app.name);
    for (const file of readdirSync(dir).filter((f) => /\.(mjs|cjs|js)$/.test(f))) {
      if (/from "\.\.\/\.\.\/src\//.test(readFileSync(join(dir, file), "utf8"))) {
        offenders.push(join(dir, file));
      }
    }
  }
  assert.deepEqual(offenders, []);
});
