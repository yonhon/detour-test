// Bombadil に field_plan を配る小さなサーバー。外へ出られない Docker のネットワーク（detour-bombadil）の中の node のコンテナで動かす
// （trials/field_plan/README.md の「段 4」）。/app に field_plan の app/（読み取りだけ）、/srv/seed.json に初めのデータを置く。
//   /start  初めのデータを localStorage（field_plan_local）に入れ、ローカルの保存（?local=1&strict=1）でアプリを開く。
//           Bombadil はここから始める。戻ってここに来ると、データは初めに戻る
//   ほか    app/ のファイル。Service Worker（sw.js）は配らない
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";

const APP = "/app";
const SEED = readFileSync("/srv/seed.json", "utf8");
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
};
const START = `<!DOCTYPE html><meta charset="utf-8"><title>start</title><script>
localStorage.clear();
localStorage.setItem("field_plan_local", ${JSON.stringify(SEED)});
location.replace("/index.html?local=1&strict=1");
</script>`;

createServer((request, response) => {
  const path = normalize(decodeURIComponent(new URL(request.url, "http://x").pathname)).replace(/^[\\/]+/, "") || "index.html";
  if (path === "start") {
    response.writeHead(200, { "content-type": TYPES[".html"], "cache-control": "no-store" });
    response.end(START);
    return;
  }
  try {
    if (path === "sw.js" || path.startsWith("..")) throw new Error("配らない");
    const body = readFileSync(join(APP, path));
    response.writeHead(200, { "content-type": TYPES[extname(path)] ?? "application/octet-stream", "content-length": body.length, connection: "close" });
    response.end(body);
  } catch {
    response.writeHead(404);
    response.end();
  }
}).listen(8080, "0.0.0.0");
