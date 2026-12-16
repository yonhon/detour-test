import assert from "node:assert/strict";
import { test } from "node:test";
import { faultFindings, faultReport } from "../src/fault-check.mjs";

const good = { fault: "reload-data", expect: "reload-data", withFault: ["reload-data", "console"], without: ["console"] };

test("faultFindings: 仕込むと指摘され、対照で異常が出なければ指摘なし（記録だけの種類は対照に出てよい）", () => {
  assert.deepEqual(faultFindings([good]), []);
});

test("faultFindings: 見逃し、対照の誤報、手順が動かない、を分ける", () => {
  const kinds = (r) => faultFindings([{ ...good, ...r }]).map((f) => `${f.side}:${f.kind}`);
  assert.deepEqual(kinds({ withFault: ["reload-screen"] }), ["仕込んだ:missed"]);
  assert.deepEqual(kinds({ without: ["reload-data"] }), ["対照:false-alarm"]);
  assert.deepEqual(kinds({ withFault: { error: "Timeout" }, without: { error: "x" } }), ["仕込んだ:script-error", "対照:script-error"]);
});

test("faultReport: 表と指摘の数", () => {
  const report = faultReport([good, { fault: "exception", expect: "exception", withFault: [], without: [] }]);
  assert.match(report, /\| reload-data \| reload-data \| reload-data、console \| console \|/);
  assert.match(report, /\| exception \| exception \| なし \| なし \|/);
  assert.match(report, /- exception（仕込んだ）: exception を指摘しない（出た指摘: なし）/);
  assert.match(faultReport([good]), /指摘なし/);
});
