// 広く探す（src/run-explore.mjs）の、ブラウザーを使わない部品。手の選び方、打つ値、新しい書き込みの見分け、手の縮め方。
import { actOf, findTarget, masked } from "./replay.mjs";

// 打つ値のうち、目的の値（values）でもでたらめな文字でもない、境目の値。空、数の端、ない日付、全角、HTML と引用符、長い文字
export const EDGE_VALUES = ["", "0", "-1", "1.5", "99999999", "2026-02-30", "テスト", "<b>x</b>", "'\"", "x".repeat(40)];
const CHARS = "abcxyz0129 -_.,/:あア漢";

// でたらめな文字（1〜12 文字）
export function randomString(random) {
  const length = 1 + Math.floor(random() * 12);
  let text = "";
  for (let i = 0; i < length; i += 1) {
    text += CHARS[Math.floor(random() * CHARS.length)];
  }
  return text;
}

// 全部の目的の values を、重ねずに並べる。日付や名前のように、アプリが受け付ける値で書き込みまで届くため（field_plan の
// 開始日のない作業の例外は、日付の欄に正しい日付を入れて初めて起きた。2026-12-13）
export const valuePool = (app) => [...new Set(Object.values(app.goals ?? {}).flatMap((goal) => goal.values ?? []))];

// 打つ値。半分は目的の値、3 割は境目の値、残りはでたらめな文字（目的の値がなければ、境目の値とでたらめな文字）
export function pickValue(random, pool) {
  const r = random();
  if (pool.length && r < 0.5) {
    return pool[Math.floor(random() * pool.length)];
  }
  if (r < 0.8) {
    return EDGE_VALUES[Math.floor(random() * EDGE_VALUES.length)];
  }
  return randomString(random);
}

// 欄の種類に合う値。数の欄（spinbutton）に文字を打つと、欄は受け付けず値が変わらない（2026-12-14、field_plan で数の欄に
// 打った 435 回のうち、数は 87 回だけだった）。Bombadil は数の欄には 1〜5 桁の数字を打ち、足して打つうちに作業の日数が
// 1 億日を超えて例外を起こした
const NUMBER_EDGES = ["0", "-1", "1.5", "99999999"];
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const DATE_EDGES = ["2026-02-30", "1900-01-01", "2099-12-31"];

const digits = (random) => String(Math.floor(random() * 10 ** (1 + Math.floor(random() * 5))));

// 日付を days 日ずらす（ずらせなければ元のまま）
function shiftDate(iso, days) {
  const time = Date.parse(`${iso}T00:00:00Z`);
  return Number.isNaN(time) ? iso : new Date(time + days * 864e5).toISOString().slice(0, 10);
}

// 部品に打つ値。数の欄には主に数字、日付の欄（今の値が日付か、名前に「日」や date を含む欄）には主に日付、ほかは pickValue
export function pickValueFor(random, element, pool) {
  const r = random();
  if (element.role === "spinbutton") {
    const numbers = pool.filter((value) => /^-?\d+(\.\d+)?$/.test(value));
    if (r < 0.7) return digits(random);
    if (r < 0.85) return NUMBER_EDGES[Math.floor(random() * NUMBER_EDGES.length)];
    return numbers.length ? numbers[Math.floor(random() * numbers.length)] : digits(random);
  }
  const dated = ISO_DATE.test(element.value ?? "") || /日|date/i.test(element.name ?? "");
  if (dated && r < 0.6) {
    const dates = pool.filter((value) => ISO_DATE.test(value));
    const q = random();
    if (q < 0.4 && ISO_DATE.test(element.value ?? "")) return shiftDate(element.value, Math.floor(random() * 121) - 60);
    if (q < 0.8 && dates.length) return dates[Math.floor(random() * dates.length)];
    return DATE_EDGES[Math.floor(random() * DATE_EDGES.length)];
  }
  return pickValue(random, pool);
}

// 部品を選ばない手の割合。ブラウザーの戻る・進むは、行き先があるときだけ（field_plan の、入力の窓のタブの切り替えの確かめと
// 戻るが重なる例外は、戻るを押して初めて起きた。2026-12-13、Bombadil）
export const WEIGHTS = { back: 0.05, forward: 0.02, escape: 0.03, enter: 0.03 };

// 次の手を選ぶ。screen は src/screen.mjs の screenForChoice の画面（押せない部品は operations が空）。nav は
// { back, forward }（戻る・進むの行き先があるか）。返すのは src/act.mjs の perform に渡す形。選べる手がなければ null。
// memo は探索のあいだ（区切りをまたいで）持つ覚え（newMemo）。used は部品ごとに選んだ回数、last は前の手で打った欄。
// 渡さなければ、毎回新しい覚えで選ぶ（どの部品も同じ重みで、続けて打たない）
export const APPEND = 0.2;
// 前の手で打った欄がまだあれば、この割合で同じ欄に足して打つ（Bombadil は数の欄に 1〜5 桁を続けて足して打ち、桁がつながって
// field_plan の作業の日数が 1 億日を超えた。detour は同じ欄に続けて打たず、10 分 × 5 回で作業の日数の欄に打った 16 回の
// 値は 3253 が最大だった。2026-12-14）
export const STREAK = 0.3;

export const newMemo = () => ({ used: new Map(), last: null });

// 部品を選んだ回数の鍵。画面の場所と、役割と、数字と ID を伏せた名前
const useKey = (screen, element) => JSON.stringify([masked(screen.path ?? ""), element.role, masked(element.name ?? "")]);

// 部品の重み。選んだ回数が少ない部品ほど重い（field_plan の台帳では、工程作業日数の切り替えが品目の画面の 100 ほどの部品に
// 埋もれ、10 分 × 5 回で 3 回しか押されなかった。2026-12-14）
// 毎回かけると、同じ部品をくり返し押して起きる壊れが出にくくなり（10 分 × 5 回で、入力の窓のタブを切り替えて起きる A が 5 回から
// 2 回に、null の split が 2 回から 0 回に）、重い画面を開く手が増えて 1 秒の手が 15〜22 から約 11 に減った。そのため半分の手だけ
export const NOVEL = 0.5;
const weightOf = (memo, screen, element) => 1 / Math.sqrt(1 + (memo.used.get(useKey(screen, element)) ?? 0));

function typeAt(random, element, pool, append) {
  const op = element.operations.includes("submit") && random() < 0.15 ? "submit" : "type";
  return { op, target: { element, value: pickValueFor(random, element, pool), ...(append ? { append: true } : {}) } };
}

export function pickAction(random, screen, nav, pool, memo = newMemo()) {
  const choice = choose(random, screen, nav, pool, memo);
  const element = choice?.target?.element;
  if (element) {
    const key = useKey(screen, element);
    memo.used.set(key, (memo.used.get(key) ?? 0) + 1);
  }
  memo.last = element && choice.op !== "tap" ? actOf(choice, screen.elements) : null;
  return choice;
}

function choose(random, screen, nav, pool, memo) {
  if (memo.last) {
    const again = findTarget(screen.elements, memo.last);
    if (again?.operations.includes("type") && random() < STREAK) {
      return typeAt(random, again, pool, true);
    }
  }
  const r = random();
  let edge = 0;
  for (const op of Object.keys(WEIGHTS)) {
    edge += WEIGHTS[op];
    if (r < edge) {
      if ((op === "back" && nav.back) || (op === "forward" && nav.forward) || op === "escape" || op === "enter") {
        return { op };
      }
      break;
    }
  }
  const targets = screen.elements.filter((element) => element.operations.includes("tap") || element.operations.includes("type"));
  if (targets.length === 0) {
    return nav.back ? { op: "back" } : null;
  }
  // 回数の重みは NOVEL の割合の手だけにかけ、残りは同じ重みで選ぶ
  const novel = random() < NOVEL;
  const weights = targets.map((element) => (novel ? weightOf(memo, screen, element) : 1));
  let left = random() * weights.reduce((sum, weight) => sum + weight, 0);
  let element = targets.at(-1);
  for (let i = 0; i < targets.length; i += 1) {
    left -= weights[i];
    if (left < 0) {
      element = targets[i];
      break;
    }
  }
  // 打てる欄は、たいてい打つ（押すだけでは何も起きない欄が多い）
  if (element.operations.includes("type") && (!element.operations.includes("tap") || random() < 0.8)) {
    // 2 割は、欄を空にせず、今の値のうしろに足して打つ（人が中身を消さずに続けて打つ形。数の欄では桁がつながって大きな数に
    // なる。Bombadil は欄を空にせずに打ち、field_plan の作業の日数が 1 億日を超えて例外になった。2026-12-14）
    return typeAt(random, element, pool, random() < APPEND);
  }
  return { op: "tap", target: { element } };
}

// 書き込みとみる問い合わせ（GET・HEAD・OPTIONS 以外）
export const isWrite = (method) => !["GET", "HEAD", "OPTIONS"].includes(String(method).toUpperCase());

// 書き込みの手の鍵。同じ部品（役割と、数字と ID を伏せた名前）を同じ操作で使った手は、どの画面でも同じ書き込みとみる
export const writeKey = (act) => JSON.stringify([act.op, act.role ?? "", masked(act.name ?? "")]);

// 区切りの手のうち、それまでの区切りに出ていない書き込みの手に印（novelWrite）を付ける。seen は区切りをまたいで持つ鍵の
// 集まり（ここで足す）。寄り道の手は数えない。返すのは新しい書き込みの手の言葉
export function markNovel(steps, seen) {
  const novel = [];
  for (const step of steps) {
    if (!step.writes || !step.act || step.detour) {
      continue;
    }
    const key = writeKey(step.act);
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    step.novelWrite = true;
    novel.push(step.chosen);
  }
  return novel;
}

// 返事の時期の確かめ（src/run-timing.mjs）に渡す形。最後の新しい書き込みの手までに切る（その先の手は、確かめる手を
// 増やさずに、流す時間と画面のずれだけを増やす）。印がなければ null
export function trimToNovel(run) {
  const last = run.steps.findLastIndex((step) => step.novelWrite);
  return last < 0 ? null : { ...run, steps: run.steps.slice(0, last + 1) };
}

// 指摘の見分け。種類と、数字と ID を伏せた 1 行目
export const signatureOf = (finding) => `${finding.kind}: ${masked(String(finding.detail ?? "").split("\n")[0])}`;

// 手の並びを縮める（うしろの手だけを試してから、delta debugging の除く側）。test(並び) が true なら、その並びでも壊れが出る。並びを n 個に分けて
// 1 つずつ除き、出たら除いたまま続け、出なければ細かく分ける。試すのは budget 回まで。返すのは { items, tries }
export async function shrink(items, test, budget) {
  let list = items;
  let n = 2;
  let tries = 0;
  // 先に、うしろの手だけで出るかを、1、2、4、… 手と倍にして試す。持ち越したデータで起きる壊れは、たいてい最後の数手で
  // 出る（2026-12-15、field_plan の持ち越した区切りの壊れは、除く側だけでは 20 回で 62〜180 手にしか縮まなかった）
  for (let k = 1; k < list.length && tries < budget; k *= 2) {
    tries += 1;
    if (await test(list.slice(-k))) {
      list = list.slice(-k);
      break;
    }
  }
  while (list.length >= 2 && tries < budget) {
    const size = Math.ceil(list.length / n);
    let reduced = false;
    for (let i = 0; i < list.length && tries < budget; i += size) {
      const rest = [...list.slice(0, i), ...list.slice(i + size)];
      tries += 1;
      if (await test(rest)) {
        list = rest;
        n = Math.max(n - 1, 2);
        reduced = true;
        break;
      }
    }
    if (!reduced) {
      if (n >= list.length) {
        break;
      }
      n = Math.min(n * 2, list.length);
    }
  }
  return { items: list, tries };
}
