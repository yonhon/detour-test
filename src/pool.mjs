// 回を並べて同時に流す（--jobs。scenario、chaos、replay、verify goals と、始める前の見回し）。items を前から順に取り、同時に
// jobs 個まで work(item, index) を流す。stop() が true を返したら、新しいものは始めない（始めたものは終わるのを待つ）。
// work が投げたときも同じく、始めたものを待ってから、最初の誤りを投げる。返すのは items の順の結果（始めなかったものは undefined）
export async function runPool(items, jobs, work, { stop = () => false } = {}) {
  const results = Array.from({ length: items.length });
  const errors = [];
  let next = 0;
  const worker = async () => {
    while (next < items.length && errors.length === 0 && !stop()) {
      const index = next;
      next += 1;
      try {
        results[index] = await work(items[index], index);
      } catch (error) {
        errors.push(error);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(jobs, items.length) }, worker));
  if (errors.length) {
    throw errors[0];
  }
  return results;
}

// 引数の --jobs。既定は 1（1 つずつ）。値の誤りは src/cli.mjs が先に止める
export const jobsOf = (args) => Number(args.jobs ?? 1);
