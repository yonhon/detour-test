// 手を行う部品。trials/actual/trial.mjs（Jev・でたらめ・寄り道つき）と trials/actual/replay.mjs（記録の再生）で使う。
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
      await loc.click({ timeout: 5000 });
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
