/**
 * v1375 — handler for `tracker.sync_now`: Sync now on one connection — the backup check straight away (story 8).
 * Payload { connection_id }.
 */
import { checkMany } from '../../_shared/tracker/trackerJob.js'

export function handle(payload, ctx, deps) {
  if (!payload?.connection_id) return { error: 'connection_id is missing from the payload' }
  return checkMany([{ connection_id: payload.connection_id }], ctx, deps)
}
