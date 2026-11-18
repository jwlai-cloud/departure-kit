// Forge queue pushes fail now and then with "400 Bad Request" (dev site, HR-105 on
// 2026-11-18; the hub's agent runtime saw the same). Retry after short waits, log each
// failure, rethrow the last. The waits stay well inside a trigger's time limit.
export async function retry(fn, { waits = [1000, 3000, 8000], sleep = (ms) => new Promise((r) => setTimeout(r, ms)), label = 'call' } = {}) {
  for (let n = 0; ; n++) {
    try {
      return await fn();
    } catch (e) {
      console.warn(`${label} failed (try ${n + 1} of ${waits.length + 1}): ${e.message}`);
      if (n >= waits.length) throw e;
      await sleep(waits[n]);
    }
  }
}
