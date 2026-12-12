// ブラウザーの探し方（src/browser.mjs）のテスト。起動はしない
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { chromeOptions, findPlaywright, globalModules } from "../src/browser.mjs";

test("Node のグローバルのフォルダーは、Windows は node.exe の隣、ほかは <prefix>/lib/node_modules", () => {
  assert.equal(globalModules("C:/node/node.exe", "win32"), join("C:/node", "node_modules"));
  assert.equal(globalModules("/usr/local/bin/node", "linux"), join("/usr/local/bin", "..", "lib", "node_modules"));
});

test("Chrome は、環境変数がなければ channel chrome、あれば実行ファイル", () => {
  assert.deepEqual(chromeOptions({}), { channel: "chrome" });
  assert.deepEqual(chromeOptions({ DETOUR_CHROME: "/opt/chrome" }), { executablePath: "/opt/chrome" });
});

test("playwright-core が見つからない所を指すと、探した所と入れ方を言う。見つかれば、見つけた所を返す", () => {
  let found;
  try {
    found = findPlaywright({});
  } catch (error) {
    assert.match(error.message, /npm install -g playwright-core/);
    return;
  }
  assert.equal(typeof found.chromium.launch, "function");
  // 環境変数が、ない所を指していても、ほかの所で見つかれば使う
  assert.equal(typeof findPlaywright({ DETOUR_PLAYWRIGHT: "/nowhere/playwright-core" }).chromium.launch, "function");
});
