// 画面を、Jev に渡す 3 つの形に読む部品。
// - 要素の表: 押せる・入れられる部品。役割、名前、状態（入力値、チェック、開閉、選択、押せない）と、できる操作
// - 画面の文: 操作できない文（見出し、本文、表の文字）。6000 字まで
// - 通知: status / alert / log の中身（保存できた、失敗した、など）
// 渡す文をアプリごとに選ぶと、渡し漏れが起きる（field_plan で、記録の窓の書き添えが Jev に渡っていなかった。2026-12-11）。
// ここでは、読み上げの木にあるものは全部渡す。e2e-inc/e2e（Apache-2.0）の @e2e-dev/decision の作りに倣った。
// 画面のハッシュ（パスと木から作る）で、操作しても画面が変わらなかったことと、同じ画面に戻ったことを見る。
import { createHash } from "node:crypto";
import { gaveUp, isTracked, lastRequestAt, requestsIdle } from "./requests.mjs";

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
  // スライダー（<input type=range>）は、値を入れる手だけ（src/act.mjs が値を流し込む）
  slider: ["type"],
};
const CHECKABLE = new Set(["checkbox", "radio", "switch", "menuitemcheckbox", "menuitemradio"]);
const LIVE = new Set(["status", "alert", "log"]);
// 行の入れ物。名前の重なる部品に、その行の文字を添える（rowContexts）
const ROWS = new Set(["row", "listitem"]);
const ROW_LIMIT = 120;
const TEXT_LIMIT = 6000;

// 読み上げの木（Playwright の ariaSnapshot）の 1 行を読む。
// 形は「- 役割 "名前" [属性] [属性]: 文」。文のあとが空で行末が「:」なら子を持つ。「- /url: …」は前の部品の性質
export function parseLine(line) {
  const m = /^(\s*)- (.*)$/.exec(line);
  if (!m) {
    return null;
  }
  const depth = m[1].length / 2;
  let rest = unwrap(m[2]);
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

// 名前に「: 」や「#」などがあると、木（YAML）は行の頭の部分を引用符で包む: - 'button "Positive amount: 21.00"':
// 包みを解いて、ふつうの行の形にする。解かないと部品を文として読み、同じ役割の部品の番号（nth）がページとずれて、
// そのあとの部品を指せなくなる（2026-12-12、Actual のレポートの画面で、162 個のうち 127 個）
const ROLE_LINE = /^[a-z]+( "| \[|$)/;

function unwrap(rest) {
  if (rest.startsWith("'")) {
    // 一重引用符の中では、'' が ' を表す
    let i = 1;
    let inner = "";
    for (; i < rest.length; i += 1) {
      if (rest[i] === "'" && rest[i + 1] === "'") {
        inner += "'";
        i += 1;
      } else if (rest[i] === "'") {
        break;
      } else {
        inner += rest[i];
      }
    }
    // 役割の行（button "..." など）のときだけ解く。ただの文を包んだ行は、文のまま読む
    return i < rest.length && ROLE_LINE.test(inner) ? inner + rest.slice(i + 1) : rest;
  }
  if (rest.startsWith('"')) {
    const end = /^"((?:[^"\\]|\\.)*)"/.exec(rest);
    if (end) {
      try {
        const inner = JSON.parse(end[0]);
        return ROLE_LINE.test(inner) ? inner + rest.slice(end[0].length) : rest;
      } catch {
        return rest;
      }
    }
  }
  return rest;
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
// （押せない部品も数える。getByRole(role).nth(nth) で指すため）。
// iframe の中の部品（readScreen が「- iframe:」の下に差し込んだ木）には、どの iframe かを frame に付ける（"0" は
// 1 つ目の iframe、"0.1" はその中の 2 つ目）。nth は iframe ごとに数える（getByRole は iframe の中まで探さないので）
export function parseTree(tree) {
  const elements = [];
  const text = [];
  const statuses = [];
  const counts = {};
  let live = null; // いま中にいる通知 { depth, parts }
  let last = null;
  let lastDepth = -1;
  const frames = [{ depth: -1, path: null, children: 0 }]; // いま中にいる iframe
  const rows = []; // いま中にいる行。{ depth, pieces: [{ text, key? }] }
  const inRow = new Map(); // 要素 → いちばん内側の行
  for (const line of tree.split("\n")) {
    const node = parseLine(line);
    if (!node) {
      continue;
    }
    while (rows.length > 0 && node.depth <= rows.at(-1).depth) {
      rows.pop();
    }
    while (frames.length > 1 && node.depth <= frames.at(-1).depth) {
      frames.pop();
    }
    const frame = frames.at(-1).path;
    if (node.role === "iframe") {
      const parent = frames.at(-1);
      const index = parent.children;
      parent.children += 1;
      frames.push({ depth: node.depth, path: parent.path === null ? String(index) : `${parent.path}.${index}`, children: 0 });
      last = null;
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
    // 名前と placeholder のある入力は、入れた値を同じ行ではなく子の「- text: 値」に出す（「- textbox "Product":」の下に
    // 「- /placeholder: …」と「- text: Cheese」）。値として読む。画面の文に入れると、欄は空に見える
    // （2026-12-13、Grocy の名前を補った版で、Cheese と打った品目の欄が空に見えていた）
    if (last && last.value === undefined && INTERACTIVE[last.role]?.includes("type") && node.role === "text" && node.depth === lastDepth + 1 && node.text) {
      last.value = node.text;
      continue;
    }
    const words = [node.name, node.text].filter(Boolean).join(" ");
    if (ROWS.has(node.role)) {
      // 行の名前（木では行の中の文字をつないだもの）は使わず、中の行ごとに集める（重なる部品の名前を除くため）
      rows.push({ depth: node.depth, pieces: [] });
    } else if (rows.length > 0 && !INTERACTIVE[node.role]) {
      // セルなどの名前は、中の文字から作られていることが多い。あとで、あとに続く文字だけでできた名前を除く（made）
      if (node.name) rows.at(-1).pieces.push({ text: node.name, made: true });
      if (node.text) rows.at(-1).pieces.push({ text: node.text });
    }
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
      const key = frame === null ? node.role : `${frame}|${node.role}`;
      const nth = (counts[key] = (counts[key] ?? -1) + 1);
      const element = { index: `e${elements.length + 1}`, role: node.role, name: node.name ?? "", nth, ...(frame === null ? {} : { frame }) };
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
      if (rows.length > 0) {
        if (element.name) rows.at(-1).pieces.push({ text: element.name, key: sameKey(element) });
        inRow.set(element, rows.at(-1));
      }
      elements.push(element);
      last = element;
      lastDepth = node.depth;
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
  rowContexts(elements, inRow);
  const joined = text.join("\n");
  return { elements, pageText: joined.length > TEXT_LIMIT ? `${joined.slice(0, TEXT_LIMIT)}…` : joined, statuses };
}

// 同じ役割、同じ名前（iframe も同じ）の部品を見分ける鍵
const sameKey = (element) => `${element.frame ?? ""}|${element.role}|${element.name}`;

// 名前の重なる部品（表の行ごとの「Track next chore schedule」など）に、行の文字（row）を添える。要素の表には、どの行の
// 部品かが出ず、Jev は選べなかった（2026-12-13、Grocy の g1。5 行に同じ名前のボタンが並び、6 手とも「合う対象なし」）。
// 行の文字は、行の中の文字と部品の名前を木の順につなぎ、名前の重なる部品の名前は除く（どの行にもあって見分けに効かない）。
// セルなどの名前で、同じ行のあとに続く文字と部品の名前だけでできたものは除く（中の文字が名前になり、重なって出る）。
// 前に集めた文字に含まれる文字も除く。行の中の文字を先に、部品の名前をあとに並べる。名前の重ならない部品には添えない
function rowContexts(elements, inRow) {
  const counts = new Map();
  for (const element of elements) {
    if (element.name) counts.set(sameKey(element), (counts.get(sameKey(element)) ?? 0) + 1);
  }
  for (const element of elements) {
    const row = inRow.get(element);
    if (!row || !element.name || counts.get(sameKey(element)) < 2) continue;
    const kept = [];
    for (const [i, piece] of row.pieces.entries()) {
      const text = piece.text.replace(/\s+/g, " ").trim();
      if (!text || (piece.key && counts.get(piece.key) > 1) || kept.some((k) => k.text.includes(text))) continue;
      if (piece.made && !row.pieces.slice(i + 1).reduce((rest, later) => rest.split(later.text).join(" "), text).trim()) continue;
      kept.push({ text, part: Boolean(piece.key) });
    }
    // 行の文字を先に、部品の名前をあとに並べる。行の中で開いたメニューの項目が、品目の名前より前に来て、切られていた
    // （2026-12-13、Grocy の在庫の表の「⋮」のメニュー）
    const joined = [...kept.filter((k) => !k.part), ...kept.filter((k) => k.part)].map((k) => k.text).join(" ");
    if (joined) element.row = joined.length > ROW_LIMIT ? `${joined.slice(0, ROW_LIMIT)}…` : joined;
  }
}

// 通知を足す。役割の名前（「status:」）だけで中身のない通知は入れない（Actual は空の status を常に置いている）
function pushStatus(statuses, live) {
  if (live.parts.length > 1) {
    statuses.push(live.parts.join(" ").trim());
  }
}

// 画面のハッシュ。パスと木から作る（木には部品の id が出ないので、そのまま使える）
export const screenHash = (path, tree) => createHash("sha256").update(`${path}\n${tree}`).digest("hex").slice(0, 12);

// ブラウザーの窓（alert・confirm）と新しいタブのように、木に出ない出来事を、次の手まで通知として Jev に渡す
// （src/invariants.mjs の watchPage が足し、src/act.mjs の perform が手の前に消す）
const notes = new WeakMap();
export const addNote = (page, text) => notes.set(page, [...(notes.get(page) ?? []), text]);
export const clearNotes = (page) => notes.delete(page);

// <details> の summary は、Chrome と画面読み上げは開け閉めのボタンとして読むが、Playwright の木には出ない（details の
// group の文になる。2026-12-13、patterns の details で押せなかった）。役割のない summary に、読む前に role=button と
// aria-expanded の印を付ける（見た目と動きは変えない。印は data-detour-summary で見分け、開け閉めのたびに付け直す）
// 印を付けられなくても（窓が閉じる途中など）、読むのは止めない
async function markSummaries(body) {
  try {
    await body.evaluate(
      () => {
        for (const s of document.querySelectorAll("summary:not([role]), summary[data-detour-summary]")) {
          s.setAttribute("data-detour-summary", "");
          s.setAttribute("role", "button");
          s.setAttribute("aria-expanded", String(Boolean(s.parentElement?.open)));
        }
      },
      null,
      { timeout: 1000 },
    );
  } catch {
    // 読むのを続ける
  }
}

// 画面読み上げが読む範囲を読む。窓（モーダル）が開いて後ろの画面が inert のときは、いちばん上の窓の中だけ
// （ariaSnapshot は inert の部品も出すので、そのままだと押せない後ろの部品まで候補になる。2026-12-12 の Actual の試し）。
// <dialog> の showModal は、後ろを inert にするが [inert] の印を付けないので、:modal でも見る（2026-12-13、field_plan の
// 実績の窓。後ろの <select> の項目を候補に出し、押して 5 秒待って失敗した。ページがスクロールすると、窓を張り付いた見出しと
// 取り違え、後ろの部品を押せるとみていた）
export async function readScreen(page, retries = 2) {
  let root = page.locator("body");
  let modal = false;
  if (await page.locator("[inert], dialog:modal").count()) {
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
  await markSummaries(page.locator("body"));
  try {
    tree = await withGroupedOptions(root, await root.ariaSnapshot({ timeout: modal ? 2000 : 10000 }));
  } catch (error) {
    // 窓を選んでから木を読むまでに窓が閉じると、ariaSnapshot は消えた窓を待ち続ける（2026-12-12、口座を作って窓が
    // 閉じる途中で 10 秒待って止まった）。窓のときは、読み直す
    if (!modal || retries <= 0) {
      throw error;
    }
    return readScreen(page, retries - 1);
  }
  const framed = await withFrames(root, tree);
  tree = framed.tree;
  const path = new URL(page.url()).pathname;
  const parsed = parseTree(tree);
  screenRead(page, tree, modal);
  return { root, modal, path, tree, hash: screenHash(path, tree), unreadFrames: framed.unread, ...parsed, statuses: [...parsed.statuses, ...(notes.get(page) ?? [])] };
}

// 画面を読むたびに流す見張り。page → (tree, modal) => void（src/invariants.mjs の watchFailures が置く）
const readHooks = new WeakMap();
export const onScreenRead = (page, hook) => readHooks.set(page, hook);
export const screenRead = (page, tree, modal) => readHooks.get(page)?.(tree, modal);

// iframe の中の部品の入れ物。frame は parseTree が付ける印（"0"、"0.1"）。なければ root のまま
export function rootOf(root, frame) {
  let r = root;
  for (const k of frame === undefined || frame === null ? [] : String(frame).split(".")) {
    r = r.locator("iframe").filter({ visible: true }).nth(Number(k)).contentFrame().locator("body");
  }
  return r;
}

// 閉じた <select> の <optgroup> の中の項目は、人には開けば見えるが、Playwright の木には出ない（getByRole("option") は数える）。
// Jev は欄を押し続けるだけで選べなかった（2026-12-23、field_plan の g10 の「直す相手」）。見出しのある欄の項目をページから
// 読み、木のその欄の下に、ページの順で並べ直す。見出しの文（label）は入れない（項目との対応を木で表せない）。
// 木の選ぶ欄の数とページの数が合わなければ、どれがどれか分からないので差し込まない
async function withGroupedOptions(root, tree) {
  try {
    if ((await root.locator("select optgroup").count()) === 0) {
      return tree;
    }
    const lists = await root.getByRole("combobox").evaluateAll((els) =>
      els.map((el) => {
        if (el.tagName !== "SELECT" || !el.querySelector("optgroup")) return null;
        const hidden = (node) => getComputedStyle(node).display === "none" || node.getAttribute("aria-hidden") === "true";
        const groupOf = (option) => option.closest("optgroup");
        return [...el.options]
          .filter((option) => !hidden(option) && !(groupOf(option) && hidden(groupOf(option))))
          .map((option) => ({
            name: (option.getAttribute("aria-label")?.trim() || option.textContent).replace(/\s+/g, " ").trim(),
            selected: option.selected,
            disabled: option.disabled || Boolean(groupOf(option)?.disabled),
          }));
      }),
    );
    return insertOptions(tree, lists);
  } catch {
    return tree; // 読む途中で画面が変わった。項目なしで読むのを続ける（settle が読み直す）
  }
}

// 木の combobox の行の下を、lists（欄の順。見出しのない欄は null）の項目で置き換える
export function insertOptions(tree, lists) {
  const lines = tree.split("\n");
  const nodes = lines.map(parseLine);
  const at = nodes.flatMap((node, i) => (node?.role === "combobox" ? [i] : []));
  if (at.length !== lists.length) {
    return tree;
  }
  for (let k = at.length - 1; k >= 0; k -= 1) {
    const list = lists[k];
    if (!list?.length) continue;
    const i = at[k];
    let end = i + 1;
    while (end < lines.length && (!nodes[end] || nodes[end].depth > nodes[i].depth)) end += 1;
    const indent = "  ".repeat(nodes[i].depth + 1);
    const options = list.map(
      ({ name, selected, disabled }) => `${indent}- option${name ? ` "${name.replace(/["\\]/g, "\\$&")}"` : ""}${disabled ? " [disabled]" : ""}${selected ? " [selected]" : ""}`,
    );
    lines.splice(i, end - i, lines[i].endsWith(":") ? lines[i] : `${lines[i]}:`, ...options);
  }
  return lines.join("\n");
}

// 読み上げの木（ariaSnapshot）は、iframe の中を読まず「- iframe」の 1 行だけを出す。Grocy の Add・Edit は iframe の
// ダイアログで開き、中の欄とボタンが Jev に見えなかった（2026-12-13）。見える iframe を順に読み、その行の下に字下げして
// 差し込む。木の iframe の行の数と、見える iframe の数が合わなければ、どれがどれか分からないので差し込まない。
// 読めなかった iframe の数を unread で返す（下見で数える）。入れ子は 4 段まで（2 段までにしていたが、patterns の iframe-3 で
// 3 段目が読めなかった。支払いの窓などは、iframe の中にさらに iframe を置くことがある）
const FRAME_LINE = /^(\s*)- iframe\b[^:]*$/;
const FRAME_DEPTH = 4;

async function withFrames(root, tree, level = 0) {
  const lines = tree.split("\n");
  const at = lines.flatMap((line, i) => (FRAME_LINE.test(line) ? [i] : []));
  if (at.length === 0) {
    return { tree, unread: 0 };
  }
  const frames = root.locator("iframe").filter({ visible: true });
  if (level >= FRAME_DEPTH || (await frames.count().catch(() => -1)) !== at.length) {
    return { tree, unread: at.length };
  }
  let unread = 0;
  for (let k = at.length - 1; k >= 0; k -= 1) {
    const body = frames.nth(k).contentFrame().locator("body");
    let inner = null;
    await markSummaries(body);
    try {
      const read = await withFrames(body, await withGroupedOptions(body, await body.ariaSnapshot({ timeout: 3000 })), level + 1);
      inner = read.tree;
      unread += read.unread;
    } catch {
      inner = null;
    }
    if (!inner || !inner.trim()) {
      unread += 1;
      continue;
    }
    const i = at[k];
    const indent = `${FRAME_LINE.exec(lines[i])[1]}  `;
    lines[i] = `${lines[i]}:`;
    lines.splice(i + 1, 0, ...inner.split("\n").map((line) => indent + line));
  }
  return { tree: lines.join("\n"), unread };
}

// 画面が落ち着くまで待ってから読む。quiet ミリ秒のあいだ画面のハッシュが変わらなければ落ち着いたとみる。timeout までに
// 落ち着かなければ、そのときの画面を settled: false で返す（動き続ける画面もあるので、止めずに記録に残す）。
// 通信を数えているページ（src/requests.mjs の trackRequests）では、手のあとに始まった通信が終わり、それからも quiet ミリ秒
// 変わらないのを待つ。timeout までに終わらなければ、画面が落ち着いていれば settled: true に、pending: true を付けて返す。
// 数えていないページで、読み込みの途中で少し止まる画面（要素 25 個のまま 2 秒近く止まってから 84 個になった画面があった）は、
// これでは見分けられない。通信によらない遅れ（タイマーなど）も同じ。最初の画面は、部品の ready が、アプリごとの「出そろった」
// 印を待つ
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
    } else if (Date.now() - Math.max(since, lastRequestAt(page)) >= quiet) {
      return { ...next, settled: true };
    }
  }
  if (isTracked(page) && Date.now() - since >= quiet) {
    gaveUp(page, Date.now() - quiet);
    return { ...screen, settled: true, pending: true };
  }
  return { ...screen, settled: false };
}

// 画面（readScreen の返り）の要素を指す。指せなければ、指し方の誤り（道具の誤り）として null
// getByRole(role).nth(nth) は、木に出ない部品も数えることがある（<optgroup> の中の項目。いまは withGroupedOptions が木に
// 入れるが、入れられないことがある）。そのときは nth がずれ、同じ名前の別の部品に当たっても名前の確かめを通ってしまう（2026-12-20、field_plan の g5。
// 入力の窓の「追加する作付の品目」の「別の菜」を選ぶ手が、前の「この作付の品目」の「別の菜」を選んでいた。前に「直す相手」
// 「作業の種類」の optgroup の項目がある）。ページで数えた同じ役割の部品の数が木と違えば、役割と名前がちょうど合う部品の中の
// 何番目かで指し直す。それも数が木と違えば、どれが木の部品か分からないので null（当て推量で押さない）
export async function locate(screen, element) {
  const { role, nth, frame } = element;
  const name = element.name ?? "";
  const root = rootOf(screen.root, frame);
  const same = screen.elements.filter((e) => (e.frame ?? null) === (frame ?? null) && e.role === role);
  let loc;
  if ((await root.getByRole(role).count()) === same.length) {
    loc = root.getByRole(role).nth(nth);
  } else {
    const named = same.filter((e) => (e.name ?? "") === name);
    const byName = root.getByRole(role, { name, exact: true });
    const at = named.findIndex((e) => e.index === element.index);
    if (name === "" || at < 0 || (await byName.count()) !== named.length) {
      return null;
    }
    loc = byName.nth(at);
  }
  if (!(await loc.count())) {
    return null;
  }
  // たどった先の 1 行目を、木と同じ読み方で読んで、役割と名前を比べる（行が引用符で包まれていても合う）
  const own = parseLine((await loc.ariaSnapshot({ timeout: 3000 }).catch(() => "")).split("\n")[0]);
  return own && own.role === role && (own.name ?? "") === name ? loc : null;
}

// 部品が押せるかを、その真ん中の点で調べる。吹き出し（popover）や画面全体の覆いが上に重なった部品と、画面読み上げのための
// 見えない部品（React Aria の Dismiss ボタン）は、木には出るが押せない。押そうとすると 5 秒待って失敗する
// （2026-12-12 までの記録で 1461 手のうち 70 手。Dismiss 約 40、覆い約 12、吹き出しやレイアウトの重なり）。
// はっきりした場合だけ外し、迷う場合は押せるとみる（外しすぎると、Jev から正しい手を隠す。押し損ねは記録に残る）:
//   invisible: 部品が 1 ピクセル以下（ラベルもない）か、幅か高さが 1 ピクセル以下ではみ出しを隠す祖先の中にある（見えなくする包み。
//              Actual の Dismiss は、1 ピクセルの包みの中の 16×6 のボタン）
//   covered:   真ん中の点が画面の中で、はみ出しを切り取るどの祖先の見える範囲の中にもあり、その点の一番上が別の部品。
//              または、点が画面か祖先の見える範囲の外で、画面全体の覆い（案内のツアー）の下にある（このときは x, y を返さない）。
//              または、点の一番上が部品の祖先か、部品が親の箱の後ろに回った負の z-index の祖先の中にある
//   ok:        それ以外。点が祖先の見える範囲の外（入れ物の中でスクロールされている）なら、Playwright が押す前にスクロールする
//              （2026-12-12、予算の表の金額のボタンがそうだった。ここを外すと、押せる部品を 10 個以上隠した）。
//              ページごとスクロールして、画面に張り付いた見出しの下に入った部品も、スクロールし直して押せる
// 返すのは、要素ごとに { hit, x, y }。ページの中で動くので、外の名前を使わない（Playwright は関数の本体だけを送る）
const hitAll = (els) => {
  // 画面全体の覆い（案内のツアー）。画面の左上と右下の隅で一番上の部品から祖先をたどり、画面をまるごと覆う最初のものが
  // 2 点で同じなら覆いとみる（真ん中はツアーの吹き出しに当たる）。部品を含むもの（アプリの外枠）は、部品ごとに覆いとしない
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const fullAt = (px, py) => {
    for (let over = document.elementFromPoint(px, py); over && over !== document.body && over !== document.documentElement; over = over.parentElement) {
      const o = over.getBoundingClientRect();
      if (o.left <= 0 && o.top <= 0 && o.right >= vw && o.bottom >= vh) return over;
    }
    return null;
  };
  // 点の一番上の部品。shadow DOM の中は、外からはホスト（入れ物）が返るので、shadow root の中へ降りて調べ直す
  // （2026-12-13、patterns の shadow-open で、shadow の中の欄を覆われたとみて外した）
  const deepAt = (px, py) => {
    let top = document.elementFromPoint(px, py);
    while (top?.shadowRoot) {
      const inner = top.shadowRoot.elementFromPoint(px, py);
      if (!inner || inner === top) break;
      top = inner;
    }
    return top;
  };
  const corner = fullAt(1, 1);
  const veil = corner && corner === fullAt(vw - 2, vh - 2) ? corner : null;
  return els.map((el) => {
    // 閉じた選ぶ欄（<select>。複数行でも multiple でもない）の項目は、箱を持たない。欄そのもので調べる（押す手は、欄で
    // その項目を選ぶ。src/act.mjs）。前は、欄が <label> の中ならラベルで、aria-label だけなら見えないとみていて、同じ作りの
    // 欄で扱いが分かれた（2026-12-13、field_plan の「足す畝の品目」の項目が候補に出ず、Jev は欄を押し続けた）
    const dropdown = el.tagName === "OPTION" ? el.closest("select") : null;
    let target = dropdown && !dropdown.multiple && dropdown.size <= 1 ? dropdown : el;
    let r = target.getBoundingClientRect();
    // 見えない入力の上にラベルがある形（チェックボックスなど）は、ラベルで見る。透明な入力（Bootstrap のチェックボックスは
    // opacity: 0 で z-index: -1。2026-12-13、Grocy で横のメニューの後ろに入っていた）も同じ。押す手もラベルを押す（src/act.mjs）
    if (r.width <= 1 || r.height <= 1 || (getComputedStyle(el).opacity === "0" && (el.closest("label") ?? el.labels?.[0]))) {
      const label = el.closest("label") ?? el.labels?.[0];
      if (!label) return { hit: "invisible" };
      target = label;
      r = target.getBoundingClientRect();
      if (r.width <= 1 || r.height <= 1) return { hit: "invisible" };
    }
    // 調べる点。折り返した文字のリンクのように箱が何行にも分かれる部品は、箱全体の中心が行のすき間（親の要素）に当たるので、
    // 最初の行の中心を見る（Playwright も、部品の最初の四角の中心を押す。2026-12-13、通知の画面の 2 行のリンクを外しすぎた）
    const rects = target.getClientRects();
    const p0 = rects.length > 1 && rects[0].width > 1 && rects[0].height > 1 ? rects[0] : r;
    const x = p0.left + p0.width / 2;
    const y = p0.top + p0.height / 2;
    let clipper = null;
    for (let box = target.parentElement; box && box !== document.body; box = box.parentElement) {
      const style = getComputedStyle(box);
      if (style.overflowX === "visible" && style.overflowY === "visible") continue;
      const b = box.getBoundingClientRect();
      if (b.width <= 1 || b.height <= 1) return { hit: "invisible" };
      if (!clipper && (x < b.left || x >= b.right || y < b.top || y >= b.bottom)) clipper = box;
    }
    // 負の z-index の祖先の中にあり、その祖先の親が重なりの基準（stacking context）を作っていなければ、親の箱が上に来て、
    // 押すと親が受け取る（どこへスクロールしても同じ）。2026-12-13、Actual のレポートの並べ替え（Edit dashboard）の画面で、
    // カレンダーのカードの日付の表が z-index: -1 になり、スクロールで隠れた日付を押せるとみて 10 手続けて押し損ねた
    for (let a = target; a && a !== document.body; a = a.parentElement) {
      const st = getComputedStyle(a);
      if (st.position === "static" || !(parseInt(st.zIndex, 10) < 0)) continue;
      const p = a.parentElement;
      if (!p || p === document.body) break;
      const ps = getComputedStyle(p);
      const root =
        (ps.position !== "static" && ps.zIndex !== "auto") ||
        ps.position === "fixed" ||
        ps.position === "sticky" ||
        Number(ps.opacity) < 1 ||
        ps.transform !== "none" ||
        ps.filter !== "none" ||
        ps.isolation === "isolate" ||
        ps.mixBlendMode !== "normal";
      const pb = p.getBoundingClientRect();
      if (!root && x >= pb.left && x < pb.right && y >= pb.top && y < pb.bottom) return { hit: "covered", ...(x >= 0 && y >= 0 && x < vw && y < vh ? { x, y } : {}) };
      break;
    }
    // 画面の外や、入れ物の中でスクロールされて隠れている部品は、Playwright が押す前にスクロールするので押せるとみる。
    // ただし画面全体の覆いがあり、部品がその中になければ、どこへスクロールしても押せない（2026-12-12、でたらめがツアーを
    // 始めた回の押し損ね）。入れ物の見える範囲を覆うかで見分けると、表の上に張り付いた見出しの下の押せる部品まで外したので、
    // 画面全体を覆うものだけを見る。入れ物の中で隠れた部品は、入れ物の見える範囲の真ん中が入れ物自身なら押せるとみる
    // （ダイアログの背景が画面を覆っていても、ダイアログの中の入れ物は背景の上にある）
    const offscreen = x < 0 || y < 0 || x >= vw || y >= vh;
    if (offscreen || clipper) {
      if (!veil || veil.contains(target)) return { hit: "ok" };
      if (clipper) {
        const b = clipper.getBoundingClientRect();
        const cx = (Math.max(b.left, 0) + Math.min(b.right, vw)) / 2;
        const cy = (Math.max(b.top, 0) + Math.min(b.bottom, vh)) / 2;
        const top = deepAt(cx, cy);
        if (top && clipper.contains(top)) return { hit: "ok" };
      }
      return { hit: "covered" };
    }
    const hit = deepAt(x, y);
    // 押せる点（速い区切りは、この点をマウスでそのまま押す。src/run-explore.mjs）。閉じた選ぶ欄の項目は、欄で選ぶので点を持たない
    const at = hit && !(dropdown && target === dropdown) ? { px: x, py: y } : {};
    if (!hit || target === hit || target.contains(hit) || el.contains(hit)) return { hit: "ok", ...at };
    if (el.labels && [...el.labels].some((label) => label.contains(hit))) return { hit: "ok" };
    // 一番上が部品の祖先なら、その祖先が押されるのを受け取る（部品の上に祖先の箱が来ている。上の負の z-index の形など）。
    // スクロールしても祖先は一緒に動くので、スクロールできる入れ物の決まり（下）より先に外す
    if (hit.contains(target)) return { hit: "covered", x, y };
    // スクロールできる入れ物の中で、重なるものが入れ物の見える範囲をまるごと覆ってはいない（画面の隅のお知らせ）なら、
    // Playwright はスクロールの位置を変えて、重なりの外で押す（2026-12-12、「Welcome to Actual!」の下の金額のボタン）。
    // 画面全体の覆い（案内のツアー）は、どこへスクロールしても押せないので外す
    for (let box = target.parentElement; box && box !== document.body; box = box.parentElement) {
      const style = getComputedStyle(box);
      const scrolls =
        (/(auto|scroll)/.test(style.overflowY) && box.scrollHeight > box.clientHeight) ||
        (/(auto|scroll)/.test(style.overflowX) && box.scrollWidth > box.clientWidth);
      if (!scrolls) continue;
      const b = box.getBoundingClientRect();
      for (let over = hit; over && over !== document.body && !over.contains(box); over = over.parentElement) {
        const o = over.getBoundingClientRect();
        if (o.left <= b.left && o.top <= b.top && o.right >= b.right && o.bottom >= b.bottom) return { hit: "covered", x, y };
      }
      return { hit: "ok" };
    }
    // ページごとスクロールする画面で、上に重なるのが画面に張り付いたもの（固定の見出し）で、部品は張り付いていないなら、
    // Playwright はスクロールの位置を変えて、重なりの外で押す。上に重なるものが画面全体を覆う（覆い）か、部品も張り付いた
    // ものの中（固定の見出しの中のリンクに重なったお知らせ）なら、どこへスクロールしても押せない。2026-12-13、Grocy の在庫の表で、
    // スクロールして見出しの下に入った行のボタンを覆われたと見て、試し押しでは 5 個押せた
    const page = document.scrollingElement;
    if (page && page.scrollHeight > page.clientHeight) {
      const pinned = (node) => {
        for (let a = node; a && a !== document.body && a !== document.documentElement; a = a.parentElement) {
          const position = getComputedStyle(a).position;
          if (position === "fixed" || position === "sticky") return a;
        }
        return null;
      };
      const pin = pinned(hit);
      if (pin && !pinned(target)) {
        const o = pin.getBoundingClientRect();
        if (!(o.left <= 0 && o.top <= 0 && o.right >= vw && o.bottom >= vh)) return { hit: "ok" };
      }
    }
    return { hit: "covered", x, y };
  });
};

// マウスを (x, y) に載せたあとに、その点の一番上が el（かその中、ラベル）か
const onTop = (el, [x, y]) => {
  let hit = document.elementFromPoint(x, y);
  // shadow DOM の中へ降りる（hitAll の deepAt と同じ）
  while (hit?.shadowRoot) {
    const inner = hit.shadowRoot.elementFromPoint(x, y);
    if (!inner || inner === hit) break;
    hit = inner;
  }
  return Boolean(hit && (el === hit || el.contains(hit) || el.closest("label")?.contains(hit) || [...(el.labels ?? [])].some((label) => label.contains(hit))));
};

// 調べた結果を要素に付け、押せない部品は操作を空にする（要素の表には残す）。hits は役割 → 結果の並び（nth の順）
// hits の鍵は、役割（iframe の中の部品は「frame|役割」。hitKey）
export const hitKey = (element) => (element.frame === undefined ? element.role : `${element.frame}|${element.role}`);

// points は役割 → 押せる点の並び（なければ点を付けない）
export function applyHits(elements, hits, points = {}) {
  return elements.map((element) => {
    const hit = hits[hitKey(element)]?.[element.nth];
    if (!hit || hit === "ok" || element.operations.length === 0) {
      const point = hit === "ok" ? points[hitKey(element)]?.[element.nth] : null;
      return point ? { ...element, point } : element;
    }
    return { ...element, [hit]: true, operations: [] };
  });
}

// 画面の要素に、押せるかを付ける。手を選ぶ前に 1 度だけ呼ぶ（settle の読み直しごとには呼ばない）。
// 覆われていると出た部品は、その点にマウスを載せて調べ直す。行にマウスを載せたときだけ前に出るボタン（Actual の予算の表の
// メニュー）は、載せる前は金額のセルが上にあるが、Playwright は押す前にマウスを載せるので押せる（2026-12-12、載せずに
// 調べると、最初の画面で 22 個を外し、うち 16 個はこの形だった）。終わったら、マウスを画面の右上の隅へよける
// fast（速い区切り）では、終わってもマウスをよけない
export async function hitTest(screen, { fast = false } = {}) {
  const page = screen.root.page();
  const hits = {};
  const points = {};
  let moved = false;
  // 役割ごと（iframe の中の部品は、iframe と役割ごと）に調べる。iframe の中の点は iframe の左上からなので、マウスを
  // 載せるときは、iframe の中身の左上（ページの座標）を足す
  const groups = new Map();
  for (const element of screen.elements) {
    groups.set(hitKey(element), { role: element.role, frame: element.frame });
  }
  for (const [key, { role, frame }] of groups) {
    const root = rootOf(screen.root, frame);
    const found = await root
      .getByRole(role)
      .evaluateAll(hitAll)
      .catch(() => []);
    const offset = await frameOffset(screen.root, frame);
    for (const [nth, h] of found.entries()) {
      // 覆いの下でスクロールされた部品は点を持たない（マウスを載せる所がない）
      if (h.hit !== "covered" || h.x === undefined || !offset) continue;
      await page.mouse.move(h.x + offset.x, h.y + offset.y);
      moved = true;
      const top = await root
        .getByRole(role)
        .nth(nth)
        .evaluate(onTop, [h.x, h.y], { timeout: 1000 })
        .catch(() => false);
      if (top) h.hit = "ok";
    }
    hits[key] = found.map((h) => h.hit);
    // iframe の中の部品は点を持たない（iframe の左上を足すのは、マウスで確かめ直すときだけ）
    if (frame === undefined || frame === null) {
      points[key] = found.map((h) => (h.hit === "ok" && h.px !== undefined ? [h.px, h.py] : null));
    }
  }
  if (moved && !fast) {
    await rest(page);
  }
  return { ...screen, elements: applyHits(screen.elements, hits, points) };
}

// iframe の中身の左上の、ページの座標。iframe の外なら 0。読めなければ null（マウスで確かめ直さない）
async function frameOffset(root, frame) {
  if (frame === undefined || frame === null) {
    return { x: 0, y: 0 };
  }
  const parts = String(frame).split(".");
  const iframe = rootOf(root, parts.length > 1 ? parts.slice(0, -1).join(".") : undefined)
    .locator("iframe")
    .filter({ visible: true })
    .nth(Number(parts.at(-1)));
  const box = await iframe.boundingBox().catch(() => null);
  const edge = await iframe.evaluate((el) => ({ x: el.clientLeft, y: el.clientTop }), null, { timeout: 1000 }).catch(() => null);
  return box && edge ? { x: box.x + edge.x, y: box.y + edge.y } : null;
}

// マウスを画面の右上の隅へよける
async function rest(page) {
  const size = page.viewportSize();
  await page.mouse.move(size ? size.width - 1 : 0, 0);
}

// 手を選ぶ前の画面。マウスを右上の隅へよけてから読み、押せるかを付ける。マウスが行に載っていると、その行にだけ出る部品
// （Actual の取引の表の「Remove tag」）が木に出て、hitTest がマウスを動かすと消える。手を決めた画面と押すときの画面が
// ずれ、部品を指せなくなっていた（2026-12-12、15 回で 7 手）。マウスの位置を決めてから読めば、hitTest の後も同じ画面になる
// options は settle に渡す（quiet など）
export async function screenForChoice(page, options) {
  await rest(page);
  return hitTest(await settle(page, options));
}

// 直前に落ち着いた画面（last。settle か、この関数の返り）のあとの、手を選ぶ前の画面。マウスをよけて 1 回読み、画面が同じで
// 通信も終わっていれば、もう 1 度は待たない（field_plan の 113 手で、2 度目の待ちの間に画面が変わったことはなかった。
// 1 手 1.7 秒のうち 0.8 秒を占めていた。2026-12-23）。違えば screenForChoice と同じく待つ。通信を数えていないページでは、
// 返事が届いたか分からないので、いつも待つ
export async function screenAfter(page, last) {
  await rest(page);
  const screen = await readScreen(page);
  if (last.settled && !last.pending && screen.hash === last.hash && requestsIdle(page)) {
    return hitTest({ ...screen, settled: true });
  }
  return hitTest(await settle(page));
}

// 落ち着くのを待たずに、いまの画面を 1 回だけ読んで、押せるかを付ける（src/run-explore.mjs の速い区切り）。マウスは
// よけない（よけるのに 1 手 8 ミリ秒かかっていた。マウスが行に載っていて出る部品も、そのまま候補にする）
export async function glance(page) {
  return hitTest({ ...(await readScreen(page)), settled: false }, { fast: true });
}
