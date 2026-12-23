// 手を行う部品。src/run-trial.mjs（Jev・でたらめ・寄り道つき）、src/run-replay.mjs（記録の再生）、src/run-survey.mjs（下見）で使う。
import { report, sameInput } from "./invariants.mjs";
import { startAction } from "./requests.mjs";
import { clearNotes, locate } from "./screen.mjs";
import { t } from "./i18n.mjs";

// 通信が落ち着くのを待つ。track を呼んだあとに始まった通信が全部終わり、idle ミリ秒のあいだ新しい通信がなければ落ち着いたとみる
// （前から続いている通信は数えない）。timeout で打ち切る
function track(page) {
  let inflight = 0;
  let last = Date.now();
  const start = () => {
    inflight += 1;
    last = Date.now();
  };
  const end = () => {
    inflight = Math.max(0, inflight - 1);
    last = Date.now();
  };
  page.on("request", start);
  page.on("requestfinished", end);
  page.on("requestfailed", end);
  return async ({ idle = 300, timeout = 3000 } = {}) => {
    const begun = Date.now();
    try {
      while (Date.now() - begun < timeout && !(inflight === 0 && Date.now() - last >= idle)) {
        await page.waitForTimeout(50);
      }
    } finally {
      page.off("request", start);
      page.off("requestfinished", end);
      page.off("requestfailed", end);
    }
  };
}

// 打ち終えた直後の欄の値（shown）が、通信が落ち着いたあとも残っているか。書き換わっていれば、見張り
// （src/invariants.mjs の watchPage）に input-changed を渡す。打った直後から欄が受け付けなかった値（数の欄の文字）は、
// あとからの書き換えではないので比べない。欄が消えた（画面が移った）ときと、値を読めない欄も見ない
async function checkKept(page, loc, element, value, shown, settled) {
  await settled();
  const now = await loc.inputValue({ timeout: 1000 }).catch(() => null);
  // 欄が打った値をはじめから受け付けなかった（数の欄に文字を打つと、欄は空になる）なら比べない。2026-12-13、Grocy の
  // 「Desired servings」に Freezer と打つと欄は空になり、そのあとアプリが 1 に戻したのを、書き換わりと取り違えた
  if (shown === null || !sameInput(value, shown)) {
    return;
  }
  if (now !== null && !sameInput(shown, now)) {
    report(page, { kind: "input-changed", detail: t("act.inputChanged", { role: element.role, name: element.name, value, now }) });
  }
}

// 手を行う。返すのは "ok"、"tool-miss"（要素を指せなかった。道具の誤り）、"failed: 理由"。
// typed(loc) は、打ち終えた直後、書き換わらないかを見る前に呼ぶ（src/run-timing.mjs が、止めていた返事をここで渡す）
// 値をキーで打たず、流し込む欄。日付・時刻の欄は、キーでは地域の形（12/13/2026 など）でしか打てず、「2026-12-13」と打つと
// 値が入らない（2026-12-13、patterns の date）。スライダーと色は、キーで値を打てない
const FILLED = new Set(["date", "datetime-local", "month", "week", "time", "range", "color"]);

// fast は、速い区切り（src/run-explore.mjs）の行い方。押すときに Playwright の確かめ（見えるか、動いていないか、ほかの部品が
// 上にないか）を待たずに押し（当たり判定は済んでいる）、打つときは 1 文字ずつの間を置かず、書き換わりも見ない
export async function perform(page, screen, choice, { typed, fast = false } = {}) {
  const limit = fast ? 1000 : 5000;
  // 前の手のあとの通知（ブラウザーの窓、新しいタブ）は、この手を選ぶ画面までで Jev に渡した
  clearNotes(page);
  startAction(page);
  if (choice.op === "escape" || choice.op === "enter") {
    await page.keyboard.press(choice.op === "escape" ? "Escape" : "Enter");
    return "ok";
  }
  if (choice.op === "back" || choice.op === "forward") {
    // ブラウザーの戻る・進む（src/run-explore.mjs の広く探す手）。行き先がなければ何も起きない（同じページの中の移り
    // （# の付く URL）でも null を返すので、返り値では見分けない）
    try {
      await (choice.op === "back" ? page.goBack({ timeout: limit }) : page.goForward({ timeout: limit }));
      return "ok";
    } catch (error) {
      return `failed: ${error.message.split("\n")[0]}`;
    }
  }
  // 速い区切りで、当たり判定が押せる点を返した部品（src/screen.mjs の hitAll）は、その点をマウスで押す。部品を探して
  // 確かめるやりとり（4〜5 回）を省く。見えない入力のラベルは、点がラベルの真ん中にある
  const point = fast && choice.op === "tap" ? choice.target.element.point : null;
  if (point) {
    await page.mouse.click(point[0], point[1]);
    return "ok";
  }
  const loc = await locate(screen, choice.target.element);
  if (!loc) {
    return "tool-miss";
  }
  try {
    const dropdownOption = choice.op === "tap" && (await loc.evaluate((el) => {
      const select = el.tagName === "OPTION" ? el.closest("select") : null;
      return select && !select.multiple && select.size <= 1 ? el.index : null;
    }, null, { timeout: limit }));
    if (dropdownOption !== null && dropdownOption !== false) {
      // 閉じた選ぶ欄の項目を押す手は、欄でその項目を選ぶ（人は欄を開いて項目を押す。ブラウザーの開いた一覧はページの外に
      // 出るので、Playwright は項目を押せない。前はラベルを押していて、項目は選ばれなかった。2026-12-13、field_plan）
      await loc.locator("xpath=ancestor::select[1]").selectOption({ index: dropdownOption }, { timeout: limit });
    } else if (choice.op === "tap") {
      // 見えない入力（1 ピクセル以下か透明）にラベルがあれば、ラベルを押す（人もラベルを押す。src/screen.mjs の hitAll と同じ見方）
      const label = await loc.evaluateHandle(
        (el) => {
          const r = el.getBoundingClientRect();
          const hidden = r.width <= 1 || r.height <= 1 || getComputedStyle(el).opacity === "0";
          return hidden ? (el.closest("label") ?? el.labels?.[0] ?? null) : null;
        },
        null,
        { timeout: limit },
      );
      try {
        await (label.asElement() ?? loc).click({ timeout: limit, ...(fast ? { force: true } : {}) });
      } finally {
        await label.dispose();
      }
    } else if (await loc.evaluate((el) => el.tagName === "SELECT", null, { timeout: limit })) {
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
        return `failed: ${t("act.noOption", { value: choice.target.value, labels: labels.slice(0, 8), more: labels.length > 8 })}`;
      }
      await loc.selectOption({ index }, { timeout: limit });
    } else {
      // 欄に入ると、前の欄から離れたことで裏の読み込みが始まることがある（Grocy は、品目の欄を離れると品目を読み込み、
      // 返ってくると数を既定の値に戻す）。入れる前から通信を数え、落ち着いたあとも入れた値のままかを見る。submit は、
      // 確定（Enter）の前に見る
      // 値は、欄を空にしてから 1 文字ずつ打つ。人と同じくキーを打たないと、打つと候補が出る欄（Grocy の品目の欄）は
      // 候補を出さず、品目が決まらない（2026-12-13。fill で流し込むと、保存で「品目が空」になった）
      const settled = track(page);
      const kind = await loc.evaluate((el) => (el.tagName === "INPUT" ? el.type : ""), null, { timeout: limit });
      // append（src/explore.mjs）は、欄を空にせず、欄の終わりへ移ってから打つ（今の値のうしろに足す）。日付などの流し込む欄は
      // 足せないので、置き換える
      const append = choice.target.append && !FILLED.has(kind);
      if (FILLED.has(kind)) {
        await loc.fill(choice.target.value, { timeout: limit });
      } else if (append) {
        await loc.focus({ timeout: limit });
        await loc.press("End", { timeout: limit });
        await loc.pressSequentially(choice.target.value, { delay: fast ? 0 : 10, timeout: limit });
      } else {
        await loc.fill("", { timeout: limit });
        await loc.pressSequentially(choice.target.value, { delay: fast ? 0 : 10, timeout: limit });
      }
      const shown = await loc.inputValue({ timeout: 1000 }).catch(() => null);
      if (typed) {
        await typed(loc);
      }
      if (!fast) {
        // 足して打ったときは、打ち終えた欄の値（前の値と打った値）が書き換わらないかを見る
        await checkKept(page, loc, choice.target.element, append ? (shown ?? choice.target.value) : choice.target.value, shown, settled);
      }
      if (choice.op === "submit") {
        await loc.press("Enter", { timeout: limit });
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
