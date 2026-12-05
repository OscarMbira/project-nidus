/** Performance budgets (D5) — milliseconds */
export const BUDGETS = {
  authShellMs: Number(process.env.E2E_BUDGET_AUTH_MS || 5000),
  listReadyMs: Number(process.env.E2E_BUDGET_LIST_MS || 4000),
  saveModalMs: Number(process.env.E2E_BUDGET_SAVE_MS || 6000),
  softNavMs: Number(process.env.E2E_BUDGET_NAV_MS || 3000),
}

/**
 * @param {number} elapsedMs
 * @param {number} budgetMs
 * @param {string} label
 * @returns {{ ok: boolean, message?: string }}
 */
export function assertWithinBudget(elapsedMs, budgetMs, label) {
  if (elapsedMs <= budgetMs) return { ok: true }
  const message = `Performance budget exceeded for ${label}: ${elapsedMs}ms > ${budgetMs}ms`
  // Match evidence stepProblems: limits confirmed 2026-12-06 (D7), so a miss fails unless E2E_PERF_MODE=warn.
  if (process.env.E2E_PERF_MODE !== 'warn') throw new Error(message)
  console.warn(`[perf warn] ${message}`)
  return { ok: false, message }
}
