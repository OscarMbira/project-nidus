/**
 * v1375 — handler for `tracker.check` (every minute): the backup check of each connection that is due
 * (Admin interval, default 15 minutes) — items updated since its last check (T4).
 */
import { checkMany } from '../../_shared/tracker/trackerJob.js'

export async function handle(_payload, ctx, deps) {
  const due = await ctx.rpc('ts_w_due_checks', {})
  if (due.error) return { error: due.error.message }
  return checkMany(due.data || [], ctx, deps)
}
