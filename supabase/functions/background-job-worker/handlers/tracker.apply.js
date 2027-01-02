/**
 * v1375 — handler for `tracker.apply`: after a webhook hint, read the item through the tracker's API and apply it
 * to its linked task (T2, T3). Payload { connection_id, item_id, deleted }.
 */
import { applyOne } from '../../_shared/tracker/trackerJob.js'

export function handle(payload, ctx, deps) {
  return applyOne(payload, ctx, deps)
}
