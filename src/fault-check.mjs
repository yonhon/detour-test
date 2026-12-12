// 壊れの確かめの感度を見た結果を、指摘と表にまとめる（README.md の「壊れないかを見る」）。
// 壊れを仕込んだアプリで決まった手順を流し、確かめがその壊れを指摘するかと、仕込まないとき（対照）に指摘しないかを見る。
// 1 つの壊れの結果の形:
//   { fault, expect, withFault: [種類...] | {error}, without: [種類...] | {error} }
//   expect は、指摘されるはずの種類（src/invariants.mjs の KINDS）。withFault・without は、出た指摘の種類の並び
import { KINDS } from "./invariants.mjs";

const failed = (value) => !Array.isArray(value);
const breaks = (kinds) => kinds.filter((kind) => KINDS[kind] === "break");

// 指摘の種類:
//   missed        壊れを仕込んだのに、その種類を指摘しない（確かめが鈍い）
//   false-alarm   仕込まないのに、壊れを指摘する（確かめが過敏、または手順の誤り）
//   script-error  手順が動かない（確かめられていない）
export function faultFindings(results) {
  const findings = [];
  for (const { fault, expect, withFault, without } of results) {
    const add = (side, kind, message) => findings.push({ fault, side, kind, message });
    if (failed(withFault)) {
      add("仕込んだ", "script-error", withFault.error);
    } else if (!withFault.includes(expect)) {
      add("仕込んだ", "missed", `${expect} を指摘しない（出た指摘: ${withFault.join("、") || "なし"}）`);
    }
    if (failed(without)) {
      add("対照", "script-error", without.error);
    } else if (breaks(without).length) {
      add("対照", "false-alarm", `仕込まないのに壊れを指摘する（${breaks(without).join("、")}）`);
    }
  }
  return findings;
}

const cell = (value) => (failed(value) ? "動かない" : value.length ? value.join("、") : "なし");

export function faultReport(results) {
  const rows = results.map((r) => `| ${r.fault} | ${r.expect} | ${cell(r.withFault)} | ${cell(r.without)} |`);
  const findings = faultFindings(results);
  const lines = ["| 壊れ | 指摘されるはず | 仕込んだときの指摘 | 対照（仕込まない）の指摘 |", "| --- | --- | --- | --- |", ...rows, ""];
  if (findings.length === 0) {
    lines.push("指摘なし: どの壊れも、仕込むと指摘され、仕込まないと壊れの指摘は出ませんでした。");
  } else {
    lines.push(`指摘 ${findings.length} 件:`);
    for (const f of findings) {
      lines.push(`- ${f.fault}（${f.side}）: ${f.message}`);
    }
  }
  return lines.join("\n");
}
