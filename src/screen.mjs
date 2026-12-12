// 画面を、Jev に渡す 3 つの形に読む部品。
// - 要素の表: 押せる・入れられる部品。役割、名前、状態（入力値、チェック、開閉、選択、押せない）と、できる操作
// - 画面の文: 操作できない文（見出し、本文、表の文字）。6000 字まで
// - 通知: status / alert / log の中身（保存できた、失敗した、など）
// 渡す文をアプリごとに選ぶと、渡し漏れが起きる（field_plan で、記録の窓の書き添えが Jev に渡っていなかった。2026-12-11）。
// ここでは、読み上げの木にあるものは全部渡す。e2e-inc/e2e（Apache-2.0）の @e2e-dev/decision の作りに倣った。
// 画面のハッシュ（パスと木から作る）で、操作しても画面が変わらなかったことと、同じ画面に戻ったことを見る。
import { createHash } from "node:crypto";

// 操作できる役割と、その役割でできる操作。type と submit は、目的に入れる値があるときだけ候補になる
export const INTERACTIVE = {
  button: ["tap"],
  link: ["tap"],
  tab: ["tap"],
  menuitem: ["tap"],
  menuitemcheckbox: ["tap"],
  menuitemradio: ["tap"],
  option: ["tap"],
  gridcell: ["tap"],
  treeitem: ["tap"],
  checkbox: ["tap"],
  radio: ["tap"],
  switch: ["tap"],
  textbox: ["tap", "type", "submit"],
  searchbox: ["tap", "type", "submit"],
  spinbutton: ["tap", "type", "submit"],
  combobox: ["tap", "type", "submit"],
};
const CHECKABLE = new Set(["checkbox", "radio", "switch", "menuitemcheckbox", "menuitemradio"]);
const LIVE = new Set(["status", "alert", "log"]);
const TEXT_LIMIT = 6000;

// 読み上げの木（Playwright の ariaSnapshot）の 1 行を読む。
// 形は「- 役割 "名前" [属性] [属性]: 文」。文のあとが空で行末が「:」なら子を持つ。「- /url: …」は前の部品の性質
export function parseLine(line) {
  const m = /^(\s*)- (.*)$/.exec(line);
  if (!m) {
    return null;
  }
  const depth = m[1].length / 2;
  let rest = m[2];
  if (rest.startsWith("/")) {
    const p = /^\/([\w-]+):\s*(.*)$/.exec(rest);
    return p ? { depth, prop: p[1], value: unquote(p[2]) } : null;
  }
  const r = /^([a-z]+)/.exec(rest);
  if (!r) {
    return { depth, role: "text", name: null, attrs: {}, text: unquote(rest) };
  }
  const role = r[1];
  rest = rest.slice(role.length);
  let name = null;
  const n = /^ "((?:[^"\\]|\\.)*)"/.exec(rest);
  if (n) {
    name = n[1].replace(/\\(.)/g, "$1");
    rest = rest.slice(n[0].length);
  }
  const attrs = {};
  for (let a; (a = /^ \[([\w-]+)(?:=([^\]]*))?\]/.exec(rest)); rest = rest.slice(a[0].length)) {
    attrs[a[1]] = a[2] ?? true;
  }
  const t = /^:\s*(.*)$/.exec(rest);
  const text = t && t[1] !== "" ? unquote(t[1]) : null;
  return { depth, role, name, attrs, text };
}

function unquote(text) {
  if (/^".*"$/.test(text)) {
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }
  return text;
}

// 木を、要素の表・画面の文・通知に分ける。要素の index は e1、e2 … の順。nth は、同じ役割の部品の中での順番
// （押せない部品も数える。getByRole(role).nth(nth) で指すため）
export function parseTree(tree) {
  const elements = [];
  const text = [];
  const statuses = [];
  const counts = {};
  let live = null; // いま中にいる通知 { depth, parts }
  let last = null;
  for (const line of tree.split("\n")) {
    const node = parseLine(line);
    if (!node) {
      continue;
    }
    if (live && node.depth <= live.depth) {
      pushStatus(statuses, live);
      live = null;
    }
    if (node.prop) {
      if (last && node.prop === "url") {
        last.url = node.value;
      }
      continue;
    }
    const words = [node.name, node.text].filter(Boolean).join(" ");
    if (LIVE.has(node.role)) {
      live = { depth: node.depth, parts: [`${node.role}:`, words].filter(Boolean) };
      if (words) {
        text.push(words);
      }
      continue;
    }
    if (live && words) {
      live.parts.push(words);
    }
    const operations = INTERACTIVE[node.role];
    if (operations) {
      const nth = (counts[node.role] = (counts[node.role] ?? -1) + 1);
      const element = { index: `e${elements.length + 1}`, role: node.role, name: node.name ?? "", nth };
      if (node.text !== null && operations.includes("type")) {
        element.value = node.text;
      }
      for (const key of ["checked", "expanded", "selected", "pressed"]) {
        if (key in node.attrs) {
          element[key] = node.attrs[key] === true ? true : node.attrs[key];
        }
      }
      // 付いていないチェックは、木に [checked] が出ないだけなので、false と明示する。書かないと、付いているのか分からない
      // （2026-12-12 の g2 で、Jev は「Off budget」のチェックボックスを 0.05 しか選ばず、付けないまま口座を作った）
      if (CHECKABLE.has(node.role) && !("checked" in element)) {
        element.checked = false;
      }
      element.disabled = Boolean(node.attrs.disabled);
      element.operations = element.disabled ? [] : operations;
      elements.push(element);
      last = element;
      continue;
    }
    last = null;
    if (words && node.role !== "img") {
      text.push(words);
    } else if (words) {
      text.push(`[image] ${words}`);
    }
  }
  if (live) {
    pushStatus(statuses, live);
  }
  const joined = text.join("\n");
  return { elements, pageText: joined.length > TEXT_LIMIT ? `${joined.slice(0, TEXT_LIMIT)}…` : joined, statuses };
}

// 通知を足す。役割の名前（「status:」）だけで中身のない通知は入れない（Actual は空の status を常に置いている）
function pushStatus(statuses, live) {
  if (live.parts.length > 1) {
    statuses.push(live.parts.join(" ").trim());
  }
}

// 画面のハッシュ。パスと木から作る（木には部品の id が出ないので、そのまま使える）
export const screenHash = (path, tree) => createHash("sha256").update(`${path}\n${tree}`).digest("hex").slice(0, 12);

// 画面読み上げが読む範囲を読む。窓（モーダル）が開いて後ろの画面が inert のときは、いちばん上の窓の中だけ
// （ariaSnapshot は inert の部品も出すので、そのままだと押せない後ろの部品まで候補になる。2026-12-12 の Actual の試し）
export async function readScreen(page, retries = 2) {
  let root = page.locator("body");
  let modal = false;
  if (await page.locator("[inert]").count()) {
    const dialogs = page.locator('[role="dialog"], [role="alertdialog"], dialog[open]');
    for (let i = (await dialogs.count()) - 1; i >= 0; i -= 1) {
      const dialog = dialogs.nth(i);
      // いちばん上に出ている窓（真ん中の点に、その窓自身が出ている）を選ぶ。窓の上に吹き出しが重なることがある
      // 数えてから調べるまでに窓が閉じると、evaluate はその窓を待ち続ける（2026-12-12、口座を作って窓が閉じる途中で
      // 30 秒待って止まった）。待ちを短くし、消えた窓は上にないとみる
      const top = await dialog
        .evaluate(
          (el) => {
            if (el.closest("[inert]")) return false;
            const r = el.getBoundingClientRect();
            if (!r.width || !r.height) return false;
            return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
          },
          null,
          { timeout: 1000 }
        )
        .catch(() => false);
      if (top && (await dialog.isVisible())) {
        root = dialog;
        modal = true;
        break;
      }
    }
  }
  let tree;
  try {
    tree = await root.ariaSnapshot({ timeout: modal ? 2000 : 10000 });
  } catch (error) {
    // 窓を選んでから木を読むまでに窓が閉じると、ariaSnapshot は消えた窓を待ち続ける（2026-12-12、口座を作って窓が
    // 閉じる途中で 10 秒待って止まった）。窓のときは、読み直す
    if (!modal || retries <= 0) {
      throw error;
    }
    return readScreen(page, retries - 1);
  }
  const path = new URL(page.url()).pathname;
  return { root, modal, path, tree, hash: screenHash(path, tree), ...parseTree(tree) };
}

// 画面が落ち着くまで待ってから読む。quiet ミリ秒のあいだ画面のハッシュが変わらなければ落ち着いたとみる。timeout までに
// 落ち着かなければ、そのときの画面を settled: false で返す（動き続ける画面もあるので、止めずに記録に残す）。
// 読み込みの途中で少し止まる画面（Actual の最初の画面は、要素 25 個のまま 2 秒近く止まってから 84 個になる）は、これでは
// 見分けられない。最初の画面は、アプリごとの「出そろった」印を待つ（trials/actual/trial.mjs の fresh）
export async function settle(page, { quiet = 750, interval = 250, timeout = 8000 } = {}) {
  const started = Date.now();
  let screen = await readScreen(page);
  let since = Date.now();
  while (Date.now() - started < timeout) {
    await page.waitForTimeout(interval);
    const next = await readScreen(page);
    if (next.hash !== screen.hash) {
      screen = next;
      since = Date.now();
    } else if (Date.now() - since >= quiet) {
      return { ...next, settled: true };
    }
  }
  return { ...screen, settled: false };
}

// 要素を指す。名前が木と違えば、指し方の誤り（道具の誤り）として null
export async function locate(root, { role, nth, name }) {
  const loc = root.getByRole(role).nth(nth);
  if (!(await loc.count())) {
    return null;
  }
  const own = (await loc.ariaSnapshot({ timeout: 3000 }).catch(() => "")).split("\n")[0];
  const want = name ? `- ${role} "${name.replace(/"/g, '\\"')}"` : `- ${role}`;
  return own.startsWith(want) ? loc : null;
}
