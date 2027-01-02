/**
 * v1375 — handler for `tracker.send`: create or update one task's tracker item, or add the removal comment
 * (PRD T2, T3-4, T4). Queued by ts_queue_send with { schema, link_id }. Returning { error } lets the queue try again
 * with back-off; public.ts_w_send_result decides when to stop (Admin maximum tries) and tells the project manager.
 */
import { sendLink } from '../../_shared/tracker/trackerJob.js'

export function handle(payload, ctx, deps) {
  return sendLink(payload, ctx, deps)
}
