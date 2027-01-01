/**
 * v1374 — handler for `accounting.refresh`: Refresh now on one ledger connection — payments and actual costs
 * straight away (story 23). Payload { schema, connection_id }.
 */
import { readMany } from '../../_shared/ledger/ledgerJob.js'

export function handle(payload, ctx, deps) {
  if (!payload?.connection_id) return { error: 'connection_id is missing from the payload' }
  const schema = payload.schema === 'sim' ? 'sim' : 'public'
  return readMany([{ schema, connection_id: payload.connection_id, provider: payload.provider || null }], ['payments', 'spend'], ctx, deps)
}
