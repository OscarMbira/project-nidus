/**
 * v1375 — handler for `tracker.renew_hooks` (daily): refresh Jira webhooks older than 20 days; Jira drops them
 * after 30.
 */
import { renewHooks } from '../../_shared/tracker/trackerJob.js'

export function handle(_payload, ctx, deps) {
  return renewHooks(ctx, deps)
}
