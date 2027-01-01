/**
 * v1374 — handler for `accounting.read_payments` (hourly): payments on invoices sent to each ledger connection
 * that is due a read (organisation setting, default every 4 hours), recorded as From-ledger payments (A8).
 */
import { readMany } from '../../_shared/ledger/ledgerJob.js'

export async function handle(_payload, ctx, deps) {
  const due = await ctx.rpc('ae_w_due_reads', { p_kind: 'payments' })
  if (due.error) return { error: due.error.message }
  return readMany(due.data || [], ['payments'], ctx, deps)
}
