// 目的。text は Jev に渡す文、values は入力欄に入れる候補の値、reached は届いたかの判定（Jev には見せない）。
// checks は、判定を確かめる決まった手順（node detour.mjs verify goals --app actual で流す。Jev は呼ばない）。
//   reach: 目的を果たす手順。判定は、手順の前に false、後に true でなければならない
//   misses: 惜しい手順（条件を 1 つ外す、確定しない、別の場所で行う）。どれも、判定は false でなければならない
// 手順は、Jev と違って名前のない部品にも届いてよい（CSS、マウスを載せて出るボタン）。差分（patches/name-controls.patch）を
// 当てていない Actual で動くように書く。
const bodyTree = (page) => page.locator("body").ariaSnapshot({ timeout: 10000 });

// 予算の表の、カテゴリの名前の右のボタン（マウスを載せたときだけ出る）から、メニューの Rename で名前を変える
async function renameCategory(page, from, to, { commit = true } = {}) {
  const name = page.locator('[data-testid="category-name"]', { hasText: new RegExp(`^${from}$`) });
  await name.hover();
  await name.locator("xpath=following-sibling::div[1]//button").click();
  await page.getByRole("menu").getByRole("button", { name: "Rename" }).click();
  const box = page.locator("input:focus");
  await box.fill(to);
  if (commit) {
    await box.press("Enter");
  }
}

async function addAccount(page, { name, balance, offBudget, create = true }) {
  await page.getByRole("button", { name: "Add account" }).click();
  const dialog = page.getByRole("dialog").last();
  await dialog.getByRole("textbox", { name: "Name:" }).fill(name);
  if (balance !== undefined) {
    await dialog.getByRole("textbox", { name: "Balance:" }).fill(balance);
  }
  if (offBudget) {
    await dialog.getByRole("checkbox", { name: "Off budget" }).check();
  }
  await dialog.getByRole("button", { name: create ? "Create" : "Cancel" }).click();
}

async function addGroup(page, name, { commit = true } = {}) {
  await page.getByRole("button", { name: "Add group" }).click();
  const box = page.getByRole("textbox", { name: "New group name" });
  await box.fill(name);
  if (commit) {
    await page.getByRole("button", { name: "Add group" }).click();
  } else {
    await box.press("Escape");
  }
}

// 口座の画面の Add New から、入力の行に支払先と金額を入れる。column は debit（支払い）か credit（入金）
async function addTransaction(page, { account, payee, amount, column = "debit", add = true }) {
  await page.getByRole("link", { name: new RegExp(`^${account}`) }).first().click();
  await page.getByRole("button", { name: "Add New" }).click();
  const row = page.locator('[data-testid="new-transaction"]');
  await row.locator('[data-testid="payee"]').click();
  await page.locator("input:focus").fill(payee);
  await page.getByRole("option", { name: /Create payee/ }).click();
  await row.locator(`[data-testid="${column}"]`).click();
  await page.locator("input:focus").fill(amount);
  if (add) {
    await row.getByRole("button", { name: "Add", exact: true }).click();
  }
}

export const GOALS = {
  g1: {
    text: "Turn on privacy mode so that amounts are hidden.",
    values: [],
    reached: async (page) => (await page.getByRole("button", { name: "Disable privacy mode" }).count()) > 0,
    checks: {
      reach: (page) => page.getByRole("button", { name: "Enable privacy mode" }).click(),
      misses: {
        "入れてから切る": async (page) => {
          await page.getByRole("button", { name: "Enable privacy mode" }).click();
          await page.getByRole("button", { name: "Disable privacy mode" }).click();
        },
      },
    },
  },
  g2: {
    text: 'Add a new off-budget account named "Trial Wallet" with a starting balance of 50.',
    values: ["Trial Wallet", "50"],
    // サイドバーの「Off budget」のリンクより後に、残高 50.00 の口座として出ていれば届いた。2026-12-12 までは口座の名前だけを
    // 見ていて、予算の外のチェックを付けずに作った口座も「届いた」にしていた（Jev も、でたらめも。trials/actual/README.md の「結果 6」）
    reached: async (page) => {
      const lines = (await bodyTree(page)).split("\n");
      const off = lines.findIndex((line) => /^\s*- link "Off budget\b/.test(line));
      const mine = lines.findIndex((line) => /^\s*- link "Trial Wallet 50\.00"/.test(line));
      return off >= 0 && mine > off;
    },
    checks: {
      reach: (page) => addAccount(page, { name: "Trial Wallet", balance: "50", offBudget: true }),
      misses: {
        "予算の外にしない": (page) => addAccount(page, { name: "Trial Wallet", balance: "50", offBudget: false }),
        "残高を入れない": (page) => addAccount(page, { name: "Trial Wallet", offBudget: true }),
        "名前が違う": (page) => addAccount(page, { name: "Trial Wallets", balance: "50", offBudget: true }),
        "入れてから取り消す": (page) => addAccount(page, { name: "Trial Wallet", balance: "50", offBudget: true, create: false }),
      },
    },
  },
  g3: {
    text: 'On the budget page, add a new category group named "Farm".',
    values: ["Farm"],
    reached: async (page) => /"Open budget menu for Farm group"/.test(await bodyTree(page)),
    checks: {
      reach: (page) => addGroup(page, "Farm"),
      misses: {
        "名前が違う": (page) => addGroup(page, "Farms"),
        "入れてから Escape": (page) => addGroup(page, "Farm", { commit: false }),
      },
    },
  },
  g4: {
    text: 'On the budget page, rename the category "Gift" to "Gifts".',
    values: ["Gifts"],
    // 表のカテゴリの名前に Gifts があり、Gift がなければ届いた（名前を入れている途中は入力欄になり、どちらもない）。
    // 2026-12-12 までは読み上げの木に Gifts の文字があるかだけを見ていて、別のカテゴリ（Food）を Gifts にしても届いたと
    // 言っていた（check-goals.mjs の惜しい手順「別のカテゴリを変える」で見つけた）
    reached: (page) =>
      page.evaluate(() => {
        const names = [...document.querySelectorAll('[data-testid="category-name"]')].map((e) => e.textContent.trim());
        return names.includes("Gifts") && !names.includes("Gift");
      }),
    checks: {
      reach: (page) => renameCategory(page, "Gift", "Gifts"),
      misses: {
        "Enter を押さない": (page) => renameCategory(page, "Gift", "Gifts", { commit: false }),
        "別のカテゴリを変える": (page) => renameCategory(page, "Food", "Gifts"),
      },
    },
  },
  g5: {
    text: 'In the account "Capital One Checking", add a new transaction: payee "Farm stand", payment 12.50.',
    values: ["Farm stand", "12.50"],
    // Capital One Checking の口座の画面で、入力の行（new-transaction）の外に、支払先と金額が合う行があれば届いた。
    // 読み上げの木の形は、名前を付ける差分（patches/name-controls.patch）で変わるので、data-testid で見る。
    // 2026-12-12 までは口座を見ていなくて、別の口座（Ally Savings）に入れても届いたと言っていた（check-goals.mjs の
    // 惜しい手順「別の口座に入れる」で見つけた）
    reached: (page) =>
      page.evaluate(
        () =>
          document.querySelector('[data-testid="account-name"]')?.textContent.trim() === "Capital One Checking" &&
          [...document.querySelectorAll('[data-testid="row"]')].some(
            (row) =>
              !row.closest('[data-testid="new-transaction"]') &&
              row.querySelector('[data-testid="payee"]')?.textContent.includes("Farm stand") &&
              row.querySelector('[data-testid="debit"]')?.textContent.includes("12.50")
          )
      ),
    checks: {
      reach: (page) => addTransaction(page, { account: "Capital One Checking", payee: "Farm stand", amount: "12.50" }),
      misses: {
        "Add を押さない": (page) => addTransaction(page, { account: "Capital One Checking", payee: "Farm stand", amount: "12.50", add: false }),
        "入金に入れる": (page) => addTransaction(page, { account: "Capital One Checking", payee: "Farm stand", amount: "12.50", column: "credit" }),
        "金額が違う": (page) => addTransaction(page, { account: "Capital One Checking", payee: "Farm stand", amount: "12.00" }),
        "別の口座に入れる": (page) => addTransaction(page, { account: "Ally Savings", payee: "Farm stand", amount: "12.50" }),
      },
    },
  },
};
