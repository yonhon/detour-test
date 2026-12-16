// field_plan の目的。text は Jev に渡す文、values は入力欄に入れる候補の値、reached は届いたかの判定（Jev には見せない）。
// checks は、判定を確かめる決まった手順（node detour.mjs verify goals --app trials/field_plan/app.mjs。Jev は呼ばない）。
//   reach: 目的を果たす手順。判定は、手順の前に false、後に true でなければならない
//   misses: 惜しい手順（条件を 1 つ外す、確定しない）。どれも、判定は false でなければならない
// 判定は、画面ではなく、保存したデータ（ローカルの保存か手元の Supabase。store.mjs）を見る。作業の記録の読み方は、field_plan のテストの
// recordLayout（tests/random/record-model.mjs）を使う。始めのデータは app.mjs の fresh（記録は 0 件、畝 2 本）。
// 手順の部品の選び方（data-act など）は、field_plan のテスト（tests/random/tools.mjs の recordAction）に合わせた。
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { FIELD_PLAN, read } from "./store.mjs";

const { recordLayout } = await import(pathToFileURL(join(FIELD_PLAN, "tests/random/record-model.mjs")).href);
const { ID } = await import(pathToFileURL(join(FIELD_PLAN, "tests/e2e/browser.mjs")).href);

const records = async (page) => recordLayout(await read(page));
const sameOn = (on, want) => Array.isArray(on) && on.length === want.length && on.every((i, k) => i === want[k]);

const LOG = "dialog.log-dialog[open]";

export async function openRecords(page) {
  const tab = page.locator('.tab-btn[data-view="today"]');
  if (!(await tab.evaluate((el) => el.classList.contains("is-active")))) {
    await tab.click();
  }
  await page.locator('.wt-tab[data-wtab="log"]').click();
  await page.locator("#logList").waitFor();
}

// 作業の記録を入れる（faults.mjs の手順も使う）。on は作付の位置（0 か 1）の並び。link は収穫の計画の実績にする、finishes は「この日で終わり」
export async function addRecord(page, { kind, date, on, link = false, finishes = true, pesticide = kind === "spray", commit = true }) {
  await openRecords(page);
  await page.locator("#logAddBtn").click();
  const dialog = page.locator(LOG);
  await dialog.locator('[data-act="kind"][data-kind="actual"]').click();
  await dialog.locator('[data-f="date"]').fill(date);
  // よく使う種類はボタン、ほか（収穫など）は「ほか…」の選び
  const button = dialog.locator(`[data-act="type"][data-code="${kind}"]`);
  if (await button.count()) {
    await button.click();
  } else {
    await dialog.locator('[data-f="typeOther"]').selectOption(kind);
  }
  for (const [i, id] of [ID.pl1, ID.pl2].entries()) {
    const chip = dialog.locator(`[data-act="bed"][data-id="${id}"]`);
    if ((await chip.evaluate((el) => el.classList.contains("is-on"))) !== on.includes(i)) {
      await chip.click();
    }
  }
  if (link) {
    const box = dialog.locator('[data-act="link"]').first();
    await box.check();
    const end = dialog.locator('[data-f="finishes"]');
    if ((await end.isChecked()) !== finishes) {
      await end.click();
    }
  }
  if (pesticide) {
    await dialog.locator('[data-in="0"][data-k="name"]').fill("試験");
    await dialog.locator('[data-results="0"] [data-act="famic-pick"]').first().click();
    const crop = dialog.locator('[data-act="famic-crop"]').first();
    await dialog.locator(".log-body", { hasText: /本剤 \d+ 回目/ }).or(crop).first().waitFor();
    if (await crop.count()) {
      await crop.click();
    }
    await dialog.locator(".log-body", { hasText: /本剤 \d+ 回目/ }).waitFor();
  }
  if (commit) {
    await dialog.locator('[data-act="save"]').click();
    await dialog.waitFor({ state: "detached" });
  }
}

// 日程のタブの畝の図の右端に、畝を足す
export async function addBeds(page, { crop = true, count = 1, commit = true } = {}) {
  await page.locator('.tab-btn[data-view="schedule"]').click();
  await page.locator("#strip").waitFor();
  if (crop) {
    await page.locator("#stripCrop").selectOption(ID.c1);
  }
  await page.locator("#stripCount").fill(String(count));
  if (commit) {
    const before = await activeBeds(page);
    await page.locator("#stripAddBtn").click();
    for (let i = 0; (await activeBeds(page)).length <= before.length; i += 1) {
      if (i >= 50) throw new Error("畝が保存されない");
      await sleep(200);
    }
  }
}

const activeBeds = async (page) => ((await read(page)).beds ?? []).filter((bed) => !bed.removed_on);

// 途中の目印（src/milestones.mjs）。記録の窓の中の目印は、窓の部品の印（aria-pressed、checked）を見る。
// 部品の選び方は、上の addRecord と同じ（field_plan の app/log-view.js、app/pesticide.js）
const has = async (page, selector) => (await page.locator(selector).count()) > 0;
const logOpen = { name: "実績の記録の窓を開いた", check: (page) => has(page, `${LOG} [data-act="kind"][data-kind="actual"][aria-pressed="true"]`) };
const typeChosen = (code, label) => ({
  name: `${label}を選んだ`,
  check: async (page) =>
    (await has(page, `${LOG} [data-act="type"][data-code="${code}"][aria-pressed="true"]`)) ||
    (await page.locator(`${LOG} [data-f="typeOther"]`).evaluateAll((els, c) => els.some((el) => el.value === c), code)),
});
const onlyBed = (i) => ({
  name: `畝${i + 1} だけを選んだ`,
  check: async (page) => {
    const on = await page.locator(`${LOG} [data-act="bed"][aria-pressed="true"]`).evaluateAll((els) => els.map((el) => el.dataset.id));
    return on.length === 1 && on[0] === [ID.pl1, ID.pl2][i];
  },
});
const dateIs = (date) => ({
  name: `日付を ${date} にした`,
  check: (page) => page.locator(`${LOG} [data-f="date"]`).evaluateAll((els, d) => els.some((el) => el.value === d), date),
});
const saved = (type, label) => ({ name: `${label}の記録を保存した`, check: async (page) => (await records(page)).some((r) => r.type === type) });

export const GOALS = {
  g1: {
    text: "畝1 の試験菜で、2026年11月9日に除草をした。その作業の記録（実績）を入れてください。",
    values: ["2026-11-09"],
    reached: async (page) => (await records(page)).some((r) => r.type === "weed" && r.date === "2026-11-09" && sameOn(r.on, [0])),
    milestones: [logOpen, typeChosen("weed", "除草"), onlyBed(0), dateIs("2026-11-09"), saved("weed", "除草")],
    checks: {
      reach: (page) => addRecord(page, { kind: "weed", date: "2026-11-09", on: [0] }),
      misses: {
        "日が違う": (page) => addRecord(page, { kind: "weed", date: "2026-11-10", on: [0] }),
        "畝が違う": (page) => addRecord(page, { kind: "weed", date: "2026-11-09", on: [1] }),
        "両方の畝": (page) => addRecord(page, { kind: "weed", date: "2026-11-09", on: [0, 1] }),
        "保存しない": (page) => addRecord(page, { kind: "weed", date: "2026-11-09", on: [0], commit: false }),
      },
    },
  },
  g2: {
    text: "畝2 の試験菜に、2026年11月16日に農薬「試験乳剤」で防除をした。その作業の記録（実績）を、使った農薬も入れて残してください。",
    values: ["2026-11-16", "試験乳剤"],
    reached: async (page) => (await records(page)).some((r) => r.type === "spray" && r.date === "2026-11-16" && sameOn(r.on, [1]) && r.pesticide),
    milestones: [
      logOpen,
      typeChosen("spray", "防除"),
      onlyBed(1),
      dateIs("2026-11-16"),
      // 農薬を選ぶと、作物名のボタンか、使用回数（作物名を選んだあと）が出る
      { name: "農薬を選んだ", check: async (page) => (await has(page, `${LOG} [data-act="famic-crop"]`)) || (await page.locator(`${LOG} .log-body`, { hasText: /本剤 \d+ 回目/ }).count()) > 0 },
      { name: "作物名まで選んだ（使用回数が出た）", check: async (page) => (await page.locator(`${LOG} .log-body`, { hasText: /本剤 \d+ 回目/ }).count()) > 0 },
      saved("spray", "防除"),
    ],
    checks: {
      reach: (page) => addRecord(page, { kind: "spray", date: "2026-11-16", on: [1] }),
      misses: {
        "農薬を入れない": (page) => addRecord(page, { kind: "spray", date: "2026-11-16", on: [1], pesticide: false }),
        "畝が違う": (page) => addRecord(page, { kind: "spray", date: "2026-11-16", on: [0] }),
        "保存しない": (page) => addRecord(page, { kind: "spray", date: "2026-11-16", on: [1], commit: false }),
      },
    },
  },
  g3: {
    text: "畝1 の試験菜の収穫を、2026年11月20日にすべて終えた。収穫の計画の実績として、収穫が終わったことがわかるように記録してください。",
    // 作業の種類の「収穫」は、よく使う種類のボタンにはなく、「ほか…」の選び（<select>）で選ぶ。detour は選びに値を入れる手で
    // 選ぶので、その値も要る（2026-12-13、入れ忘れて Jev が選びを押し続けた）
    values: ["2026-11-20", "収穫"],
    reached: async (page) => (await records(page)).some((r) => r.type === "harvest" && r.date === "2026-11-20" && sameOn(r.on, [0]) && sameOn(r.linked, [0]) && r.finishes),
    milestones: [
      logOpen,
      typeChosen("harvest", "収穫"),
      onlyBed(0),
      dateIs("2026-11-20"),
      { name: "計画の実績にした", check: (page) => has(page, `${LOG} [data-act="link"]:checked`) },
      { name: "この日で終わりにした", check: (page) => has(page, `${LOG} [data-f="finishes"]:checked`) },
      saved("harvest", "収穫"),
    ],
    checks: {
      reach: (page) => addRecord(page, { kind: "harvest", date: "2026-11-20", on: [0], link: true }),
      misses: {
        "計画につながない": (page) => addRecord(page, { kind: "harvest", date: "2026-11-20", on: [0] }),
        "終わりにしない": (page) => addRecord(page, { kind: "harvest", date: "2026-11-20", on: [0], link: true, finishes: false }),
        "畝が違う": (page) => addRecord(page, { kind: "harvest", date: "2026-11-20", on: [1], link: true }),
        // 目印（窓の中の選び）を確かめるため。保存の前なので、窓の中の目印はどれも満たす
        "保存しない": (page) => addRecord(page, { kind: "harvest", date: "2026-11-20", on: [0], link: true, commit: false }),
      },
    },
  },
  g4: {
    text: "区画 A の右端に、試験菜を植える畝を 1 本足してください。",
    // 品目は「足す畝の品目」の選び（<select>）で選ぶので、その値も要る（2026-12-13、入れ忘れて品目なしで足した）
    values: ["1", "試験菜"],
    // 畝が 3 本になり、足した畝に試験菜の作付がある
    reached: async (page) => {
      const data = await read(page);
      const beds = (data.beds ?? []).filter((bed) => !bed.removed_on);
      const added = beds.filter((bed) => bed.id !== ID.bed1 && bed.id !== ID.bed2);
      return beds.length === 3 && added.length === 1 && (data.plantings ?? []).some((p) => p.bed_id === added[0].id && p.crop_id === ID.c1);
    },
    milestones: [
      { name: "日程の畝の図を開いた", check: (page) => page.locator("#strip").isVisible() },
      { name: "足す畝の品目に試験菜を選んだ", check: async (page) => (await page.locator("#stripCrop").isVisible()) && (await page.locator("#stripCrop").inputValue()) === ID.c1 },
      { name: "畝を足した", check: async (page) => (await activeBeds(page)).length > 2 },
    ],
    checks: {
      reach: (page) => addBeds(page),
      misses: {
        "2 本足す": (page) => addBeds(page, { count: 2 }),
        "品目を選ばない": (page) => addBeds(page, { crop: false }),
        "足さない": (page) => addBeds(page, { commit: false }),
      },
    },
  },
};

// 始めの場所を、目的の操作のある画面にした版（g1s〜g4s）。文・値・判定・確かめの手順は元の目的と同じ。
// 元の目的は圃場図から始まり、Jev は場所を探す所で止まった（段 2）。field_plan の中の比べ（tests/random/*-compare.mjs）は、
// 候補の文が場所を教え（「今日のタブの『＋ 入力する』で」）、畝の図の比べは畝の図から始める。それに近づけ、「場所を探す」と
// 「窓の中を操作する」のどちらで止まるかを分ける（trials/field_plan/README.md の「段 2b」）
async function openSchedule(page) {
  await page.locator('.tab-btn[data-view="schedule"]').click();
  await page.locator("#strip").waitFor();
}
for (const [id, start] of [["g1", openRecords], ["g2", openRecords], ["g3", openRecords], ["g4", openSchedule]]) {
  GOALS[`${id}s`] = { ...GOALS[id], start };
}
// g4s は日程の畝の図から始まるので、その目印は初めから満たす（verify goals の milestone-start）。外して、残りで数える
GOALS.g4s.milestones = GOALS.g4.milestones.slice(1);
