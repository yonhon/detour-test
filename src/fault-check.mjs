// 異常の確かめの感度を見た結果を、指摘と表にまとめる（README.ja.md の「寄り道を混ぜる」）。
// 不具合を仕込んだアプリで決まった手順を流し、確かめがその不具合を指摘するかと、仕込まないとき（対照）に指摘しないかを見る。
// 1 つの異常の結果の形:
//   { fault, expect, withFault: [種類...] | {error}, without: [種類...] | {error} }
//   expect は、指摘されるはずの種類（src/invariants.mjs の KINDS）。withFault・without は、出た指摘の種類の並び
import { KINDS } from "./invariants.mjs";
import { t } from "./i18n.mjs";

const failed = (value) => !Array.isArray(value);
const breaks = (kinds) => kinds.filter((kind) => KINDS[kind] === "break");

// 指摘の種類:
//   missed        不具合を仕込んだのに、その種類を指摘しない（確かめが鈍い）
//   false-alarm   仕込まないのに、異常を指摘する（確かめが過敏、または手順の誤り）
//   script-error  手順が動かない（確かめられていない）
export function faultFindings(results) {
  const findings = [];
  for (const { fault, expect, withFault, without } of results) {
    const add = (side, kind, message) => findings.push({ fault, side, kind, message });
    if (failed(withFault)) {
      add(t("faultCheck.planted"), "script-error", withFault.error);
    } else if (!withFault.includes(expect)) {
      add(t("faultCheck.planted"), "missed", t("faultCheck.missed", { expect, got: withFault }));
    }
    if (failed(without)) {
      add(t("faultCheck.control"), "script-error", without.error);
    } else if (breaks(without).length) {
      add(t("faultCheck.control"), "false-alarm", t("faultCheck.falseAlarm", { got: breaks(without) }));
    }
  }
  return findings;
}

const cell = (value) => (failed(value) ? t("common.broken") : value.length ? value.join(t("common.listSep")) : t("common.none"));

export function faultReport(results) {
  const rows = results.map((r) => `| ${r.fault} | ${r.expect} | ${cell(r.withFault)} | ${cell(r.without)} |`);
  const findings = faultFindings(results);
  const lines = [t("faultCheck.header"), "| --- | --- | --- | --- |", ...rows, ""];
  if (findings.length === 0) {
    lines.push(t("faultCheck.clean"));
  } else {
    lines.push(`${t("common.findings", { n: findings.length })}:`);
    for (const f of findings) {
      lines.push(`- ${f.fault}${t("common.paren", { text: f.side })}: ${f.message}`);
    }
  }
  return lines.join("\n");
}
