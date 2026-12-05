/**
 * Page performance (v1360 S0, gap G5; limits from PRD D7).
 *
 * The browser's own PerformanceObserver APIs — no extra library. Injected before any page script runs
 * (page.addInitScript), read after each step. LCP is only meaningful for a full page load (the first screen after
 * page.goto / reload); in-app page changes are measured by the step's own time instead. Firefox does not report
 * layout shifts or interactions, so CLS / INP are "not measured" there (null), never a pass by default.
 */

export const LIMITS = {
  lcpMs: Number(process.env.E2E_LIMIT_LCP_MS || 2500),
  cls: Number(process.env.E2E_LIMIT_CLS || 0.1),
  inpMs: Number(process.env.E2E_LIMIT_INP_MS || 200),
  requestMs: Number(process.env.E2E_LIMIT_REQUEST_MS || 5000),
  // Timed actions (D7)
  signInMs: Number(process.env.E2E_LIMIT_SIGNIN_MS || 5000),
  listMs: Number(process.env.E2E_LIMIT_LIST_MS || 4000),
  saveMs: Number(process.env.E2E_LIMIT_SAVE_MS || 6000),
  pageChangeMs: Number(process.env.E2E_LIMIT_PAGE_MS || 3000),
}

/** Limits confirmed by the owner on 2026-12-06 (D7): misses fail. E2E_PERF_MODE=warn turns them back into warnings (local diagnosis only). */
export const perfMode = () => (process.env.E2E_PERF_MODE === 'warn' ? 'warn' : 'fail')

export const VITALS_INIT_SCRIPT = `(() => {
  if (window.__nidusVitals) return;
  const v = { lcp: null, cls: null, inp: null, longTasks: 0 };
  v.reset = () => { v.cls = v.cls === null ? null : 0; v.inp = null; v.longTasks = 0; };
  window.__nidusVitals = v;
  const watch = (type, fn, extra) => { try { new PerformanceObserver((l) => l.getEntries().forEach(fn)).observe({ type, buffered: true, ...extra }); return true } catch (e) { return false } };
  watch('largest-contentful-paint', (e) => { v.lcp = Math.round(e.renderTime || e.startTime); });
  if (watch('layout-shift', (e) => { if (!e.hadRecentInput) v.cls = (v.cls || 0) + e.value; })) v.cls = v.cls || 0;
  watch('event', (e) => { if (e.interactionId) v.inp = Math.max(v.inp || 0, Math.round(e.duration)); }, { durationThreshold: 16 });
  watch('longtask', () => { v.longTasks += 1; });
})();`

/** Current values from the page, or nulls when the page has gone (navigation) or the script is missing. */
export async function readVitals(page) {
  const empty = { lcp: null, cls: null, inp: null, longTasks: null }
  try {
    const v = await page.evaluate(() => {
      const x = window.__nidusVitals
      return x ? { lcp: x.lcp, cls: x.cls === null ? null : Math.round(x.cls * 1000) / 1000, inp: x.inp, longTasks: x.longTasks } : null
    })
    return v || empty
  } catch {
    return empty
  }
}

/** Start a fresh measurement window for CLS / INP / long tasks (LCP stays: it belongs to the page load). */
export async function resetVitals(page) {
  await page.evaluate(() => window.__nidusVitals?.reset?.()).catch(() => {})
}

/**
 * Compare measurements with the limits. Returns a list of misses: [{ metric, value, limit }].
 * `timing` = { ms, limitMs } for a timed action (sign-in, list, save, page change).
 */
export function rateVitals(vitals = {}, { timing = null, slowRequests = [] } = {}, limits = LIMITS) {
  const misses = []
  if (vitals.lcp != null && vitals.lcp > limits.lcpMs) misses.push({ metric: 'LCP', value: vitals.lcp, limit: limits.lcpMs })
  if (vitals.cls != null && vitals.cls > limits.cls) misses.push({ metric: 'CLS', value: vitals.cls, limit: limits.cls })
  if (vitals.inp != null && vitals.inp > limits.inpMs) misses.push({ metric: 'INP', value: vitals.inp, limit: limits.inpMs })
  if (timing && timing.limitMs && timing.ms > timing.limitMs) misses.push({ metric: 'Time', value: timing.ms, limit: timing.limitMs })
  for (const r of slowRequests) misses.push({ metric: 'Request', value: r.ms, limit: limits.requestMs, detail: r.url })
  return misses
}
