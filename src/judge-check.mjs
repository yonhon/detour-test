// 目的の判定（reached）を、決まった手順で確かめた結果を、指摘にまとめる（README.md の「目的の判定を確かめる」）。
// 1 つの目的の結果の形:
//   { goal, start: true|false|{error}, reach: true|false|{error}, misses: [{ name, reached: true|false|{error} }] }
//   start は最初の画面での判定、reach は届く手順の後の判定、misses は惜しい手順ごとの判定。{error} は手順や判定が動かなかったとき
//   milestones（目印のある目的だけ）: { names, start: [値], reach: [値], misses: [{ name, end: [値] }] }。値は true|false|{error}

const failed = (value) => typeof value === "object" && value !== null;

// 指摘の種類:
//   start-reached   最初の画面で、もう届いたと言う（判定が何も見ていない）
//   reach-missed    届く手順の後に、届いていないと言う（判定がきつすぎるか、手順の誤り）
//   miss-reached    惜しい手順の後に、届いたと言う（判定が甘い）
//   script-error    手順か判定が動かない（確かめられていない）
//   milestone-start 目印が最初の画面で、もう満たしたと言う（何も見ていない）
//   milestone-error 目印の判定が動かない
export function judgeFindings(results) {
  const findings = [];
  for (const { goal, start, reach, misses, milestones } of results) {
    const add = (script, kind, message) => findings.push({ goal, script, kind, message });
    if (milestones) {
      milestones.names.forEach((name, i) => {
        const value = milestones.start?.[i];
        if (failed(value)) add(`目印「${name}」`, "milestone-error", value.error);
        else if (value) add(`目印「${name}」`, "milestone-start", "最初の画面で、もう満たしたと言う");
      });
    }
    if (failed(start)) {
      add("最初の画面", "script-error", start.error);
    } else if (start) {
      add("最初の画面", "start-reached", "最初の画面で、もう届いたと言う");
    }
    if (failed(reach)) {
      add("届く手順", "script-error", reach.error);
    } else if (!reach) {
      add("届く手順", "reach-missed", "届く手順の後に、届いていないと言う");
    }
    for (const miss of misses) {
      if (failed(miss.reached)) {
        add(miss.name, "script-error", miss.reached.error);
      } else if (miss.reached) {
        add(miss.name, "miss-reached", "惜しい手順で、届いたと言う（判定が甘い）");
      }
    }
  }
  return findings;
}

const mark = (value, want) => (failed(value) ? "動かない" : value === want ? "○" : "×");

// 目的ごとの表と、指摘の一覧。○ は判定が期待どおり（最初と惜しい手順は false、届く手順は true）
export function judgeReport(results) {
  const rows = results.map(({ goal, start, reach, misses }) => {
    const missCells = misses.map((m) => `${m.name} ${mark(m.reached, false)}`).join("、");
    return `| ${goal} | ${mark(start, false)} | ${mark(reach, true)} | ${missCells || "（なし）"} |`;
  });
  const findings = judgeFindings(results);
  const lines = ["| 目的 | 最初の画面 | 届く手順 | 惜しい手順 |", "| --- | --- | --- | --- |", ...rows, ""];
  // 目印の値。最初の画面は false でなければならない。手順の後の値は読むためのもの（画面の目印は、窓を閉じると false に戻る）
  const value = (v) => (failed(v) ? "動かない" : v === undefined ? "—" : v ? "○" : "・");
  for (const { goal, milestones } of results) {
    if (!milestones) continue;
    lines.push(`${goal} の目印（○ 満たす、・ 満たさない）`, "", `| 目印 | 最初の画面 | 届く手順の後 | ${milestones.misses.map((m) => m.name).join(" | ")} |`, `| --- | --- | --- |${milestones.misses.map(() => " --- |").join("")}`);
    milestones.names.forEach((name, i) => {
      lines.push(`| ${name} | ${value(milestones.start?.[i])} | ${value(milestones.reach?.[i])} | ${milestones.misses.map((m) => value(m.end?.[i])).join(" | ")} |`);
    });
    lines.push("");
  }
  if (findings.length === 0) {
    lines.push("指摘なし: どの判定も、最初の画面と惜しい手順で false、届く手順で true でした。");
  } else {
    lines.push(`指摘 ${findings.length} 件:`);
    for (const f of findings) {
      lines.push(`- ${f.goal} ${f.script}: ${f.message}`);
    }
  }
  return lines.join("\n");
}
