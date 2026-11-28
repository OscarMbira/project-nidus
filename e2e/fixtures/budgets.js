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
 */
export function assertWithinBudget(elapsedMs, budgetMs, label) {
  if (elapsedMs > budgetMs) {
    throw new Error(`Performance budget exceeded for ${label}: ${elapsedMs}ms > ${budgetMs}ms`)
  }
}
