// Grocy の目的。text は Jev に渡す文、values は入力欄に入れる候補の値、reached は届いたかの判定（Jev には見せない）。
// checks は、判定を確かめる決まった手順（node detour.mjs verify goals --app trials/grocy/app.mjs。Jev は呼ばない）。
//   reach: 目的を果たす手順。判定は、手順の前に false、後に true でなければならない
//   misses: 惜しい手順（条件を 1 つ外す、確定しない、取り消す）。どれも、判定は false でなければならない
// 判定は、画面ではなく API でデータを見る（demo モードは API にキーが要らない）。この回で足された行だけを見るため、
// app.mjs の fresh が、開いたときの行の番号の最大（base）を控える。
// 手順は、Jev と違って名前のない部品にも、URL にも届いてよい。品目と家事を選ぶ欄は名前のない入力（打つと候補が出て、
// Tab で最初に合う候補に決まる）。

// 開いたときの行の番号の最大。app.mjs の fresh が setBase で入れる
let base = null;
export const setBase = (value) => {
  base = value;
};

// 判定に使う表を API で読む
const read = (page, tables) =>
  page.evaluate(async (tables) => {
    // 並べて読む（通信に遅れを入れた回で、1 つずつ読むと表の数だけ待つ）
    const rows = await Promise.all(tables.map(async (table) => (await fetch(`/api/objects/${table}`)).json()));
    return Object.fromEntries(tables.map((table, i) => [table, rows[i]]));
  }, tables);

export const BASE_TABLES = ["chores_log", "shopping_list", "stock_log"];
export const baseOf = async (page) => {
  const data = await read(page, BASE_TABLES);
  return Object.fromEntries(BASE_TABLES.map((t) => [t, Math.max(0, ...data[t].map((row) => Number(row.id)))]));
};

const fresh = (rows, table) => rows.filter((row) => Number(row.id) > (base?.[table] ?? Infinity));

// demo のデータの番号（コンテナを作り直しても同じ）
const CHEESE = 10;
// Chocolate は Milk Chocolate・Dark Chocolate の親で、食べると子の在庫から減ることがある（2 個食べると Chocolate と
// Milk Chocolate が 1 個ずつ減った）。判定がややこしくなるので、親子のない Yogurt を使う
const YOGURT = 9;
const MOP = 2; // 家事「Mop the kitchen floor」
const FREEZER = 6;

const go = (page, path) => page.goto(new URL(path, page.url()).href, { waitUntil: "load" });

// 名前のない選ぶ欄に打って、Tab で候補に決める
// 決めたあと、品目の情報（単位、置き場所、既定の数）を読み込み終えるまで待つ。待たずに数を入れると、読み込みが返ってきて
// 数を 1 に戻す。これはアプリのバグ（trials/grocy/README.md の「目的」）。ここでは判定を見るために待つ
async function pick(page, id, text) {
  const box = page.locator(`#${id}`);
  await box.click();
  await box.pressSequentially(text, { delay: 20 });
  await box.press("Tab");
  await page.waitForLoadState("networkidle");
}

async function amount(page, value) {
  const box = page.locator("#display_amount");
  await box.fill(String(value));
  await box.press("Tab");
}

// 家事を済ませた印。家事の記録の画面（Chore tracking）から
async function trackChore(page, chore, { commit = true } = {}) {
  await go(page, "/choretracking");
  await pick(page, "chore_id_text_input", chore);
  if (commit) {
    await page.getByRole("button", { name: "OK", exact: true }).click();
    await page.locator(".toast-success").waitFor();
  }
}

// 買い物リストに足す。リストの画面の Add item は iframe のダイアログで開くので、同じ画面を直に開く
async function addToList(page, product, count, { commit = true } = {}) {
  await go(page, "/shoppinglistitem/new?list=1");
  await pick(page, "product_id_text_input", product);
  await amount(page, count);
  if (commit) {
    await page.locator("#save-shoppinglist-button").click();
    await page.waitForURL(/\/shoppinglist(\?|$)/);
  }
}

async function consume(page, product, count, { spoiled = false, undo = false } = {}) {
  await go(page, "/consume");
  await pick(page, "product_id_text_input", product);
  await amount(page, count);
  if (spoiled) {
    await page.getByText("Spoiled", { exact: true }).click();
  }
  await page.locator("#save-consume-button").click();
  const toast = page.locator(".toast-success");
  await toast.waitFor();
  if (undo) {
    await toast.getByRole("link", { name: "Undo" }).click();
    await page.locator(".toast-success", { hasText: /undone/i }).waitFor();
  }
}

async function transfer(page, product, count, to) {
  await go(page, "/transfer");
  await pick(page, "product_id_text_input", product);
  // 置き場所の表示は「Fridge (Default location)」
  await page.locator("#location_id_from").selectOption({ label: "Fridge (Default location)" });
  await page.waitForLoadState("networkidle");
  await amount(page, count);
  await page.locator("#location_id_to").selectOption({ label: to });
  await page.locator("#save-transfer-button").click();
  await page.locator(".toast-success").waitFor();
}

async function addLocation(page, name, { commit = true } = {}) {
  await go(page, "/location/new");
  await page.locator("#name").fill(name);
  if (commit) {
    await page.locator("#save-location-button").click();
    await page.waitForURL(/\/locations/);
  }
}

export const GOALS = {
  g1: {
    text: 'Mark the chore "Mop the kitchen floor" as done.',
    values: ["Mop the kitchen floor"],
    reached: async (page) => {
      const { chores_log } = await read(page, ["chores_log"]);
      return fresh(chores_log, "chores_log").some((row) => Number(row.chore_id) === MOP && Number(row.undone) === 0 && Number(row.skipped) === 0);
    },
    checks: {
      reach: (page) => trackChore(page, "Mop the kitchen floor"),
      misses: {
        "別の家事": (page) => trackChore(page, "Take out the trash"),
        "OK を押さない": (page) => trackChore(page, "Mop the kitchen floor", { commit: false }),
      },
    },
  },
  g2: {
    text: 'Put 2 packs of "Cheese" on the shopping list.',
    values: ["Cheese", "2"],
    reached: async (page) => {
      const { shopping_list } = await read(page, ["shopping_list"]);
      return shopping_list.some((row) => Number(row.product_id) === CHEESE && Number(row.amount) === 2);
    },
    checks: {
      reach: (page) => addToList(page, "Cheese", 2),
      misses: {
        "数が違う": (page) => addToList(page, "Cheese", 1),
        "別の品目": (page) => addToList(page, "Milk", 2),
        "保存しない": (page) => addToList(page, "Cheese", 2, { commit: false }),
      },
    },
  },
  g3: {
    text: 'Record that one "Yogurt" was eaten.',
    values: ["Yogurt", "1"],
    // この回の食べた記録（consume）で、Yogurt の合計が -1、取り消していない、傷んで捨てた（spoiled）でない
    reached: async (page) => {
      const { stock_log } = await read(page, ["stock_log"]);
      const rows = fresh(stock_log, "stock_log").filter((row) => row.transaction_type === "consume" && Number(row.undone) === 0);
      const mine = rows.filter((row) => Number(row.product_id) === YOGURT);
      return mine.length > 0 && mine.reduce((sum, row) => sum + Number(row.amount), 0) === -1 && mine.every((row) => Number(row.spoiled) === 0);
    },
    checks: {
      reach: (page) => consume(page, "Yogurt", 1),
      misses: {
        "数が違う": (page) => consume(page, "Yogurt", 2),
        "別の品目": (page) => consume(page, "Cookies", 1),
        "傷んで捨てた": (page) => consume(page, "Yogurt", 1, { spoiled: true }),
        "取り消す": (page) => consume(page, "Yogurt", 1, { undo: true }),
      },
    },
  },
  g4: {
    text: 'Move all "Cheese" from the Fridge to the Freezer.',
    values: ["Cheese", "5", "Fridge", "Freezer"],
    // Cheese の在庫が全部（5 パック）冷凍庫にある
    reached: async (page) => {
      const { stock } = await read(page, ["stock"]);
      const rows = stock.filter((row) => Number(row.product_id) === CHEESE);
      return rows.length > 0 && rows.every((row) => Number(row.location_id) === FREEZER) && rows.reduce((sum, row) => sum + Number(row.amount), 0) === 5;
    },
    checks: {
      reach: (page) => transfer(page, "Cheese", 5, "Freezer"),
      misses: {
        "一部だけ": (page) => transfer(page, "Cheese", 1, "Freezer"),
        "別の置き場所": (page) => transfer(page, "Cheese", 5, "Pantry"),
      },
    },
  },
  g5: {
    text: 'Add a new storage location named "Garden shed".',
    values: ["Garden shed"],
    reached: async (page) => {
      const { locations } = await read(page, ["locations"]);
      return locations.some((row) => row.name.trim() === "Garden shed");
    },
    checks: {
      reach: (page) => addLocation(page, "Garden shed"),
      misses: {
        "名前が違う": (page) => addLocation(page, "Garden"),
        "保存しない": (page) => addLocation(page, "Garden shed", { commit: false }),
      },
    },
  },
};
