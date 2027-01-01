/**
 * v1374 — handler for `accounting.send`: one issued invoice, credit note or internal-recharge journal to the
 * organisation's Xero or Sage ledger (A4, A5, A11). Queued by public.ae_dispatch with { schema, record_id }.
 * Returning { error } lets the queue try again with back-off; public.ae_send_result decides when to stop
 * (the organisation's maximum tries) and marks the record Failed with a notice.
 */
import { sendRecord } from '../../_shared/ledger/ledgerJob.js'

export function handle(payload, ctx, deps) {
  return sendRecord(payload, ctx, deps)
}
