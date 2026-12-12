// Grocy の、名前を補った版（Actual の patches/name-controls.patch に当たる）。Grocy は Docker のイメージなので、ファイルに
// 差分を当てる代わりに、ページ（と iframe）を開くたびに、アプリの前にスクリプトを流して名前を足す。
// 足すのは、アプリがすでに持っている文字だけ:
//   品目・家事・レシピを選ぶ欄（id が *_text_input の入力）: その欄を指すはずだった <label for="*">（*_text_input の * の部分） の文字（Product など）。
//     Grocy のラベルは、隠れた <select> を指していて、打ち込む欄には名前がない
//   文字のないボタンとリンク: ツールチップの文字（title。Bootstrap は data-original-title へ移して title を空にする）
// ツールチップもない「⋮」のボタンは、そのままにする。記録の版に「+名前を補う」と付く。
// コマンドは detour.mjs の --app trials/grocy/named.mjs（記録は trials/grocy/runs/ に置かれる）
import base, { version } from "./app.mjs";

function addNames() {
  const tip = (el) => el.getAttribute("title") || el.getAttribute("data-original-title") || el.getAttribute("data-bs-original-title");
  const run = () => {
    for (const input of document.querySelectorAll("input[id$='_text_input']:not([aria-label])")) {
      const label = document.querySelector(`label[for='${input.id.replace(/_text_input$/, "")}']`);
      const text = label?.textContent.trim().split("\n")[0].trim();
      if (text) input.setAttribute("aria-label", text);
    }
    for (const el of document.querySelectorAll("a:not([aria-label]), button:not([aria-label])")) {
      const text = tip(el);
      if (!el.textContent.trim() && text) el.setAttribute("aria-label", text);
    }
  };
  document.addEventListener("DOMContentLoaded", () => {
    run();
    new MutationObserver(run).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["title", "data-original-title", "data-bs-original-title"] });
  });
}

export default {
  ...base,
  version: () => `${version()}+名前を補う`,
  fresh: (browser, options = {}) => base.fresh(browser, { ...options, init: addNames }),
};
