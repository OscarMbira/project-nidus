/**
 * v1374 — handler for `accounting.read_spend` (hourly): once a day, at the organisation's hour in its own time
 * zone, spend tagged with each project's tracking code becomes locked From-ledger actual costs (A7).
 */
import { readMany } from '../../_shared/ledger/ledgerJob.js'

export async function handle(_payload, ctx, deps) {
  const due = await ctx.rpc('ae_w_due_reads', { p_kind: 'spend' })
  if (due.error) return { error: due.error.message }
  return readMany(due.data || [], ['spend'], ctx, deps)
}
