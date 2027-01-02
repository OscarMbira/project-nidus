/**
 * v1375 — handler for `tracker.hook`: register a linked project's Jira webhook / Azure DevOps service hook, or
 * remove one ({ action: 'register', project_id } · { action: 'remove', connection_id, hook_id, then_forget }).
 */
import { hookAction } from '../../_shared/tracker/trackerJob.js'

export function handle(payload, ctx, deps) {
  return hookAction(payload, ctx, deps)
}
