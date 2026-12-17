import assert from "node:assert/strict";
import { test } from "./test-api.mjs";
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

test("faultReport: 全文。手順が動かないときは表に「動かない」と出し、指摘の行に理由を書く", () => {
  const report = faultReport([
    { fault: "f1", expect: "reload-data", withFault: { error: "t" }, without: [] },
    { fault: "f2", expect: "exception", withFault: ["exception"], without: { error: "u" } },
  ]);
  assert.equal(
    report,
    [
      "| 仕込む不具合 | 指摘されるはず | 仕込んだときの指摘 | 対照（仕込まない）の指摘 |",
      "| --- | --- | --- | --- |",
      "| f1 | reload-data | 動かない | なし |",
      "| f2 | exception | exception | 動かない |",
      "",
      "指摘 2 件:",
      "- f1（仕込んだ）: t",
      "- f2（対照）: u",
    ].join("\n")
  );
});
