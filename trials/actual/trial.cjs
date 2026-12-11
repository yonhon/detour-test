// Actual Budget（third_party/actual の手元のクローン）を題材に、画面の読み上げの木（Playwright の ariaSnapshot）だけを Jev に渡し、
// 押せる・入れられる部品から自動で並べた候補で目的に向かわせる試し（2026-12-12）。field_plan の比べ（tests/random/compare-core.mjs）の
// 「段階 1」を、アプリの決まりを書かずに試す。読み上げの木で読めない所は、画面読み上げを使う人にも分かりにくい所なので、
// Jev が迷う所はアクセシビリティの見直し候補にもなる。
// 送るのは、Actual の「Try the demo」の作り物の家計簿の木だけ（本物のデータの家計簿では流さない。本物のデータを Jev に送らないため）。
// 前もって Actual を http://localhost:3001 で立ち上げておく（README.md）。
// 実行: node trial.cjs [--driver jev|random] [--goals g1,g2] [--steps 15] [--runs 1] [--seed 1]
//   --driver jev のときだけ、環境変数 TYPESAFE_API_KEY が要る
const { chromium } = require("C:/Users/kyonh/AppData/Roaming/fnm/node-versions/v24.16.0/installation/node_modules/playwright-core");
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");

const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const URL = "http://localhost:3001";
const OUT = path.join(__dirname, "runs");
const UNSURE = 0.4;
const STUCK = 5;

const args = Object.fromEntries(
  process.argv
    .slice(2)
    .join(" ")
    .split("--")
    .filter(Boolean)
    .map((part) => part.trim().split(/\s+/))
);
const DRIVER = args.driver ?? "random";
const LIMIT = Number(args.steps ?? 15);
const RUNS = Number(args.runs ?? 1);
const SEED = Number(args.seed ?? 1);

// 目的。text は Jev に渡す文、values は入力欄に入れる候補の値、reached は届いたかの判定（画面の読み上げの木と page で見る）
const GOALS = {
  g1: {
    text: "Turn on privacy mode so that amounts are hidden.",
    values: [],
    reached: async (page) => (await page.getByRole("button", { name: "Disable privacy mode" }).count()) > 0,
  },
  g2: {
    text: 'Add a new off-budget account named "Trial Wallet" with a starting balance of 50.',
    values: ["Trial Wallet", "50"],
    reached: async (page) => (await page.getByRole("link", { name: /^Trial Wallet\b/ }).count()) > 0,
  },
  g3: {
    text: 'On the budget page, add a new category group named "Farm".',
    values: ["Farm"],
    reached: async (page) => /"Open budget menu for Farm group"/.test(await bodyTree(page)),
  },
  g4: {
    text: 'On the budget page, rename the category "Gift" to "Gifts".',
    values: ["Gifts"],
    // 名前を入れている途中（入力欄の値）ではなく、表の文字として出ていれば届いた
    reached: async (page) => /^\s*- text:.*\bGifts\b/m.test(await bodyTree(page)),
  },
  g5: {
    text: 'In the account "Capital One Checking", add a new transaction: payee "Farm stand", payment 12.50.',
    values: ["Farm stand", "12.50"],
    reached: async (page) => /^\s*- text: \d\d\/\d\d\/\d{4} Farm stand\b/m.test(await bodyTree(page)),
  },
};
const goalIds = (args.goals ?? Object.keys(GOALS).join(",")).split(",");

// 種から決まる乱数（mulberry32）
function randomTools(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ROLES = ["button", "link", "textbox", "checkbox", "combobox", "menuitem", "menuitemcheckbox", "tab", "option", "radio", "switch", "spinbutton", "gridcell"];
const LINE = new RegExp(`^(\\s*)- (${ROLES.join("|")})(?: "((?:[^"\\\\]|\\\\.)*)")?(.*)$`);
const hash = (text) => createHash("sha256").update(text).digest("hex").slice(0, 12);

// 読み上げの木から、押せる・入れられる部品の候補を作る。部品は、役割ごとの木の中の順番（getByRole(role).nth(i)）で指す。
// 外のサイトへのリンクと、使えない部品（disabled）は入れない
function candidatesOf(tree, goal) {
  const lines = tree.split("\n");
  const seen = {};
  const list = [];
  lines.forEach((line, i) => {
    const m = LINE.exec(line);
    if (!m) {
      return;
    }
    const [, indent, role, rawName, rest] = m;
    const nth = (seen[role] = (seen[role] ?? -1) + 1);
    if (/\[disabled\]/.test(rest)) {
      return;
    }
    const next = lines[i + 1] ?? "";
    if (role === "link" && /\/url: https?:/.test(next)) {
      return;
    }
    const name = rawName === undefined ? null : rawName.replace(/\\"/g, '"');
    const where = `line ${i + 1}`;
    const label = name ? `${role} "${name}"` : `unnamed ${role}`;
    const target = { role, nth, name };
    if (["textbox", "spinbutton", "combobox"].includes(role)) {
      for (const value of goal.values) {
        list.push({ action: { type: "fill", target, value }, text: `Type "${value}" into ${label} (${where})` });
        list.push({ action: { type: "fill", target, value, enter: true }, text: `Type "${value}" into ${label} and press Enter (${where})` });
      }
      list.push({ action: { type: "click", target }, text: `Click ${label} (${where})` });
      return;
    }
    list.push({ action: { type: "click", target }, text: `${role === "checkbox" ? "Toggle" : "Click"} ${label} (${where})` });
    void indent;
  });
  list.push({ action: { type: "key", key: "Escape" }, text: "Press Escape" });
  list.push({ action: { type: "key", key: "Enter" }, text: "Press Enter" });
  return list.map((item, i) => ({ ...item, key: `c${String(i + 1).padStart(3, "0")}` }));
}

// 部品を指す（root は、読んだ木の元。窓が開いていれば窓）。名前が木と違えば、指し方の誤り（道具の誤り）として null
async function locate(root, { role, nth, name }) {
  const loc = root.getByRole(role).nth(nth);
  if (!(await loc.count())) {
    return null;
  }
  const own = (await loc.ariaSnapshot({ timeout: 3000 }).catch(() => "")).split("\n")[0];
  const want = name ? `- ${role} "${name.replace(/"/g, '\\"')}"` : `- ${role}`;
  return own.startsWith(want) ? loc : null;
}

async function act(page, screen, action) {
  if (action.type === "key") {
    await page.keyboard.press(action.key);
    return "ok";
  }
  const loc = await locate(screen.root, action.target);
  if (!loc) {
    return "tool-miss";
  }
  try {
    if (action.type === "fill") {
      await loc.fill(action.value, { timeout: 5000 });
      if (action.enter) {
        await loc.press("Enter", { timeout: 5000 });
      }
    } else {
      await loc.click({ timeout: 5000 });
    }
    return "ok";
  } catch (error) {
    // 待ち切れの理由（ほかの部品が上に重なっている、見えていない、など）は、エラーの詳しい行の最後に出る
    const lines = error.message.replace(/\x1b\[[0-9;]*m/g, "").split("\n").filter((line) => line.trim().startsWith("-"));
    const reason = lines.filter((line) => !/waiting \d+ms|retrying click action|attempting click action|waiting for element to be visible/.test(line)).at(-1) ?? lines.at(-1);
    return `failed: ${error.message.split("\n")[0]}${reason ? ` / ${reason.trim().slice(0, 200)}` : ""}`;
  }
}

const bodyTree = (page) => page.locator("body").ariaSnapshot({ timeout: 10000 });

// 画面読み上げが読む範囲。窓（モーダル）が開いていて後ろの画面が inert のときは、窓の中だけ（ariaSnapshot は inert の部品も出すので、
// そのまま使うと、押せない後ろの部品まで候補になる。2026-12-12 の試しで、押せなかった手はどれも inert だった）
async function readScreen(page) {
  if (await page.locator("[inert]").count()) {
    const dialogs = page.locator('[role="dialog"], [role="alertdialog"], dialog[open]');
    for (let i = (await dialogs.count()) - 1; i >= 0; i -= 1) {
      const dialog = dialogs.nth(i);
      // いちばん上に出ている窓（真ん中の点に、その窓自身が出ている）を選ぶ。案内の窓の上に吹き出しが重なることがある
      const top = await dialog.evaluate((el) => {
        if (el.closest("[inert]")) return false;
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) return false;
        return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
      });
      if ((await dialog.isVisible()) && top) {
        return { root: dialog, modal: true, tree: await dialog.ariaSnapshot({ timeout: 10000 }) };
      }
    }
  }
  const body = page.locator("body");
  return { root: body, modal: false, tree: await body.ariaSnapshot({ timeout: 10000 }) };
}
const numbered = (tree) =>
  tree
    .split("\n")
    .map((line, i) => `${i + 1}: ${line}`)
    .join("\n");

async function fresh(browser) {
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: "en-US", timezoneId: "Asia/Tokyo" });
  const page = await context.newPage();
  await page.goto(URL, { waitUntil: "load", timeout: 120000 });
  await page.getByRole("button", { name: "Try the demo" }).click({ timeout: 60000 });
  await page.getByRole("link", { name: "Budget", exact: true }).waitFor({ timeout: 60000 });
  await page.waitForTimeout(3000);
  return { context, page };
}

async function solve(browser, goalId, run, jev) {
  const goal = GOALS[goalId];
  const { context, page } = await fresh(browser);
  const random = randomTools(SEED * 1000 + run * 100 + Number(goalId.slice(1)));
  const steps = [];
  const history = [];
  const visits = new Map();
  let same = 0;
  let screen = await readScreen(page);
  let result = "limit";
  for (let step = 1; step <= LIMIT; step += 1) {
    const { tree } = screen;
    if (await goal.reached(page)) {
      result = "reached";
      break;
    }
    const list = candidatesOf(tree, goal);
    let chosen;
    let answer = null;
    if (DRIVER === "jev") {
      const state = {
        screen:
          "A personal budgeting app in the browser. accessibility_tree is the page as a screen reader exposes it (Playwright aria snapshot), with line numbers. You only know what it shows." +
          (screen.modal ? " A dialog is open: the tree shows only the dialog, and the page behind it cannot be used until it closes." : ""),
        accessibility_tree: numbered(tree),
        goal: goal.text,
        history,
      };
      answer = await jev.choose(state, "You use this app. Choose the single next action that brings the app closer to the goal.", Object.fromEntries(list.map((item) => [item.key, item.text])));
      chosen = list.find((item) => item.key === answer.choice);
    } else {
      chosen = list[Math.floor(random() * list.length)];
    }
    const before = hash(tree);
    const outcome = await act(page, screen, chosen.action);
    await page.waitForTimeout(1500);
    screen = await readScreen(page);
    const after = hash(screen.tree);
    same = after === before ? same + 1 : 0;
    visits.set(after, (visits.get(after) ?? 0) + 1);
    const changed = outcome !== "ok" ? `could not do it (${outcome})` : after === before ? "nothing changed" : "the screen changed";
    history.push({ step, action: chosen.text, result: changed });
    const top = answer ? Object.entries(answer.probabilities).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([key, p]) => ({ p: Number(p.toFixed(2)), text: list.find((item) => item.key === key)?.text })) : null;
    steps.push({ step, candidates: list.length, modal: screen.modal, chosen: chosen.text, outcome, changed: after !== before, top });
    if (same >= STUCK || Math.max(...visits.values()) >= STUCK) {
      result = "stuck";
      break;
    }
  }
  if (result === "limit" && (await goal.reached(page))) {
    result = "reached";
  }
  await page.screenshot({ path: path.join(OUT, `${DRIVER}-${goalId}-run${run}.png`) });
  await context.close();
  return { goal: goalId, run, result, steps };
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  let jev = null;
  if (DRIVER === "jev") {
    const { jevClient } = await import("file:///C:/Users/kyonh/Project/field_plan/tests/random/jev.mjs");
    jev = jevClient();
  }
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const results = [];
  try {
    for (let run = 1; run <= RUNS; run += 1) {
      for (const goalId of goalIds) {
        const r = await solve(browser, goalId, run, jev);
        results.push(r);
        const unsure = r.steps.filter((s) => s.top && s.top[0].p < UNSURE).length;
        const misses = r.steps.filter((s) => s.outcome !== "ok").length;
        const flat = r.steps.filter((s) => !s.changed).length;
        const sizes = r.steps.map((s) => s.candidates);
        console.log(
          `${goalId} run${run}: ${r.result}、${r.steps.length} 手、候補 ${Math.min(...sizes)}〜${Math.max(...sizes)} 個、画面の変わらない手 ${flat}、できなかった手 ${misses}${DRIVER === "jev" ? `、確率 ${UNSURE} 未満 ${unsure}` : ""}`
        );
      }
    }
  } finally {
    await browser.close();
    const file = path.join(OUT, `${DRIVER}-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
    fs.writeFileSync(file, JSON.stringify(results, null, 1));
    console.log(`記録: ${file}`);
    if (jev) {
      const spent = jev.spent();
      console.log(`Jev: ${spent.calls} 回、入力 ${spent.inputTokens} トークン、$${spent.usd.toFixed(4)}`);
    }
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
