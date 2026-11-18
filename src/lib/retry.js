// Forge queue pushes fail now and then with "400 Bad Request" (dev site, HR-105 on
// 2026-11-18; the hub's agent runtime saw the same). Retry after short waits, log each
// failure, rethrow the last. The hub measured the 400 window after a deploy at tens of
// seconds, so the default matches the runtime's trigger backoff (2, 5, 15 s; triggers get 55 s).
export async function retry(fn, { waits = [2000, 5000, 15000], sleep = (ms) => new Promise((r) => setTimeout(r, ms)), label = 'call' } = {}) {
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
