// 2 つの記録の比べの本体（計算は src/report.mjs の compareRecords。README.ja.md の「記録を比べる」）。scenario・chaos の記録
// （runs/*.json）を読み、目的と動かし手ごとに、届いた回と途中の目印を「基準 → 新規」で並べる。アプリもブラウザーも開かない
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { UsageError } from "./args.mjs";
import { currentDrivers } from "./replay.mjs";
import { compareRecords } from "./report.mjs";
import { t } from "./i18n.mjs";

// scenario・chaos の記録を読む。回の並びでなければ（fuzz の区切り、下見や返事の時期の記録）、使い方の誤りで止める。
// 動かし手の前の名前は、今の名前に読み替える（src/replay.mjs の currentDrivers）
export function readTrialRecord(file) {
  const records = JSON.parse(readFileSync(file, "utf8"));
  if (!Array.isArray(records) || records.some((r) => typeof r?.goal !== "string" || !Array.isArray(r.steps))) {
    throw new UsageError(t("compare.notTrial", { file }));
  }
  return currentDrivers(records);
}

const listOf = (value) => (value === undefined ? null : String(value).split(","));

// files は [基準, 新規]。args は src/args.mjs の parseArgs の形（--goals、--drivers）。表を出し、文を返す
export function runCompare(args, files) {
  const [before, after] = files.map(readTrialRecord);
  const text = compareRecords(before, after, { names: files.map((f) => basename(f)), goals: listOf(args.goals), drivers: listOf(args.drivers) });
  console.log(text);
  return text;
}
