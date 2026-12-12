// 手を行う部品。src/run-trial.mjs（Jev・でたらめ・寄り道つき）、src/run-replay.mjs（記録の再生）、src/run-survey.mjs（下見）で使う。
import { locate } from "./screen.mjs";

// 手を行う。返すのは "ok"、"tool-miss"（要素を指せなかった。道具の誤り）、"failed: 理由"
export async function perform(page, screen, choice) {
  if (choice.op === "escape" || choice.op === "enter") {
    await page.keyboard.press(choice.op === "escape" ? "Escape" : "Enter");
    return "ok";
  }
  const loc = await locate(screen.root, choice.target.element);
  if (!loc) {
    return "tool-miss";
  }
  try {
    if (choice.op === "tap") {
      // 見えない入力（1 ピクセル以下か透明）にラベルがあれば、ラベルを押す（人もラベルを押す。src/screen.mjs の hitAll と同じ見方）
      const label = await loc.evaluateHandle(
        (el) => {
          const r = el.getBoundingClientRect();
          const hidden = r.width <= 1 || r.height <= 1 || getComputedStyle(el).opacity === "0";
          return hidden ? (el.closest("label") ?? el.labels?.[0] ?? null) : null;
        },
        null,
        { timeout: 5000 },
      );
      try {
        await (label.asElement() ?? loc).click({ timeout: 5000 });
      } finally {
        await label.dispose();
      }
    } else if (await loc.evaluate((el) => el.tagName === "SELECT", null, { timeout: 5000 })) {
      // 選ぶ欄（<select>。役割は combobox）は、値と同じ表示の項目を選ぶ。同じ表示の項目がなく、値で始まる項目が 1 つだけ
      // なら、それを選ぶ（Grocy の置き場所は「Fridge (Default location)」と出る。人も「Fridge」を選ぶ）。Enter は送らない
      const value = choice.target.value.trim();
      const labels = await loc.evaluate((el) => [...el.options].map((o) => o.label.trim()));
      let index = labels.indexOf(value);
      if (index < 0) {
        const starts = labels.flatMap((label, i) => (value && label.startsWith(value) ? [i] : []));
        index = starts.length === 1 ? starts[0] : -1;
      }
      if (index < 0) {
        return `failed: 選べる項目にない値 "${choice.target.value}"（${labels.slice(0, 8).join("、")}${labels.length > 8 ? " など" : ""}）`;
      }
      await loc.selectOption({ index }, { timeout: 5000 });
    } else {
      await loc.fill(choice.target.value, { timeout: 5000 });
      if (choice.op === "submit") {
        await loc.press("Enter", { timeout: 5000 });
      }
    }
    return "ok";
  } catch (error) {
    // 待ち切れの理由（ほかの部品が上に重なっている、見えていない、など）は、エラーの詳しい行の最後に出る
    const lines = error.message.replace(/\x1b\[[0-9;]*m/g, "").split("\n").filter((line) => line.trim().startsWith("-"));
    const reason = lines.filter((line) => !/waiting \d+ms|retrying click action|attempting click action|waiting for element to be visible/.test(line)).at(-1) ?? lines.at(-1);
    return `failed: ${error.message.split("\n")[0]}${reason ? ` / ${reason.trim().slice(0, 200)}` : ""}`;
  }
}
