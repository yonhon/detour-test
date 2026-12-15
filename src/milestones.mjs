// 目的の途中の目印。目的の reached（届いたか）だけでは、届く回が少ないとき、版や道具の直しの違いがぶれに埋もれる
// （2026-12-15 の field_plan、24 本のうち 2 本の差）。目印は、目的に要る条件を 1 つずつ見る判定で、Jev には見せない。
// 目的の milestones は [{ name, check(page) }]。check は、いまの画面か保存したデータが、その条件を満たすかを返す。
// 手ごとに全部を調べ、目印ごとに初めて満たした手と、同時に満たした数のいちばん多い所（best）を残す。
// 画面の目印（窓の中の選び）は、窓を閉じると消えるので、「1 度でも満たしたか」と「同時にいくつ満たしたか」を分けて見る。

// 目印をいま調べる。check が投げたら、満たしていないとし、誤りの文を残す
export async function milestoneState(goal, page) {
  const states = [];
  for (const milestone of goal.milestones ?? []) {
    try {
      states.push({ ok: Boolean(await milestone.check(page)) });
    } catch (error) {
      states.push({ ok: false, error: error.message.split("\n")[0] });
    }
  }
  return states;
}

// 1 回ぶんの目印を数える。update(step, page) を、始めの画面（step 0）と、手のあとの画面ごとに呼ぶ
export function milestoneTracker(goal) {
  const list = goal.milestones ?? [];
  const first = list.map(() => null);
  const errors = list.map(() => null);
  let best = 0;
  let bestStep = null;
  return {
    async update(step, page) {
      if (list.length === 0) return;
      const states = await milestoneState(goal, page);
      states.forEach((state, i) => {
        if (state.ok && first[i] === null) first[i] = step;
        if (state.error && errors[i] === null) errors[i] = state.error;
      });
      const now = states.filter((state) => state.ok).length;
      if (now > best) {
        best = now;
        bestStep = step;
      }
    },
    // 記録に残す形。目印のない目的は undefined（記録に欄を作らない）
    result() {
      if (list.length === 0) return undefined;
      return {
        passed: list.map((milestone, i) => ({ name: milestone.name, step: first[i], ...(errors[i] ? { error: errors[i] } : {}) })),
        best,
        bestStep,
        total: list.length,
      };
    },
  };
}
