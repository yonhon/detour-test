// 始める前の見回しと、見つけた場所の覚え書き。初めての画面では、目的の場所（field_plan の日程タブの畝の図）がどこにあるかを
// 知らずに、ほかの所を探し続けた（2026-12-15 の g4、どの版でも 0/3）。見回しは、タブやメニューを 1 度ずつ開いてみる人に当たり、
// どの画面にどの部品があるかだけを渡す（手順は渡さない）。その回で通った場所は足さない（直前の操作と重なる。src/run-trial.mjs）。
//
// 場所: 窓の開いていない画面で、それまでに覚えたどの場所とも、押せる部品の顔ぶれが大きく違う画面（似ている度合い SIMILAR 未満）。
// 場所ごとに、そこへ来た手と、始めの画面にない部品の名前（PLACE_CONTROLS 個まで。選びの項目 option は除く。入れていた版では、
// 日程の場所の 15 個が品目と畝の項目で埋まり、「右端に追加」が入らなかった）を残す。
// 見回し（lookAround）: 始めの画面の部品を 1 つずつ、新しい文脈で押す。窓を開かず、データも変えずに別の場所へ移った部品だけを、
// 場所として覚える。新しい文脈で押すので、押したことは本番の回に残らない。Jev は呼ばない。
import { perform } from "./act.mjs";
import { openFor, snapshotOf } from "./app.mjs";
import { diffSnapshots } from "./invariants.mjs";
import { runPool } from "./pool.mjs";
import { actOf, choiceOf } from "./replay.mjs";
import { trackRequests } from "./requests.mjs";
import { screenForChoice, settle } from "./screen.mjs";
import { t } from "./i18n.mjs";

const SIMILAR = 0.5;
const PLACE_CONTROLS = 20;
const MAX_PLACES = 10;
const NAV_ROLES = new Set(["button", "link", "tab", "menuitem", "treeitem"]);

const controlKey = (element) => `${element.role} ${JSON.stringify(element.name)}`;
// 押せる、名前のある部品の顔ぶれ
export const controlsOf = (screen) => new Set(screen.elements.filter((e) => e.name && e.operations.length > 0).map(controlKey));

export function similarity(a, b) {
  if (a.size === 0 && b.size === 0) return 1;
  let both = 0;
  for (const key of a) if (b.has(key)) both += 1;
  return both / (a.size + b.size - both);
}

// 覚え書き。start は始めの画面
export function placeMemory(start) {
  const base = controlsOf(start);
  const places = [{ reachedBy: "the start screen", controls: base, shown: [] }];
  return {
    // 画面が新しい場所なら覚えて true を返す
    add(screen, reachedBy) {
      if (screen.modal || places.length >= MAX_PLACES) return false;
      const controls = controlsOf(screen);
      if (places.some((place) => similarity(place.controls, controls) >= SIMILAR)) return false;
      places.push({ reachedBy, controls, shown: [...controls].filter((key) => !base.has(key) && !key.startsWith("option ")).slice(0, PLACE_CONTROLS) });
      return true;
    },
    // Jev に渡す形。始めの画面のほかに場所がなければ null
    lines() {
      if (places.length <= 1) return null;
      return places.slice(1).map((place) => `${place.reachedBy} -> controls there: ${place.shown.join(", ")}`);
    },
    size: () => places.length - 1,
  };
}

// 見回し。goal の始めの画面で、押せる部品（NAV_ROLES）を 1 つずつ新しい文脈で押し、別の場所へ移る部品を返す。
// 返すのは [{ reachedBy, screen }]（screen は移った先の画面。placeMemory の add に渡す）。log は 1 行ずつの知らせ、
// jobs は同時に押す部品の数
export async function lookAround(app, browser, goal, { log = () => {}, jobs = 1 } = {}) {
  const first = await openFor(app, browser, goal);
  let start;
  let candidates;
  try {
    start = await screenForChoice(first.page);
    candidates = start.modal ? [] : start.elements.filter((e) => NAV_ROLES.has(e.role) && e.name && e.operations.includes("tap"));
  } finally {
    await first.context.close();
  }
  const base = controlsOf(start);
  const found = await runPool(candidates, jobs, async (element) => {
    const act = actOf({ op: "tap", target: { element } }, start.elements);
    const { context, page } = await openFor(app, browser, goal);
    trackRequests(page);
    try {
      const screen = await screenForChoice(page);
      const choice = choiceOf(act, screen.elements);
      if (!choice) return null;
      const before = await snapshotOf(app, page);
      const outcome = await perform(page, screen, choice);
      const after = await settle(page);
      const data = await snapshotOf(app, page);
      const moved = outcome === "ok" && !after.modal && (before === null || data === null || diffSnapshots(before, data) === null) && similarity(base, controlsOf(after)) < SIMILAR;
      if (moved) {
        return { reachedBy: `on the start screen, tap ${controlKey(element)}`, screen: after };
      }
    } catch (error) {
      log(t("places.tapFailed", { control: controlKey(element), reason: error.message.split("\n")[0] }));
    } finally {
      await context.close();
    }
    return null;
  });
  const places = found.filter(Boolean);
  log(t("places.summary", { tapped: candidates.length, found: places.length }));
  return { start, found: places };
}
