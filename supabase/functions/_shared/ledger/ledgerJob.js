/**
 * v1374 — what the accounting.* worker handlers do (rule 80). The worker reads and writes only through the
 * service-role functions public.ae_w_* (SQL v1751); tokens are opened here with LEDGER_TOKEN_KEY and renewed
 * when they are about to expire. The Simulator practice ledger never comes here for sending (it is delivered in
 * the database); its reads go through public.ae_w_practice_read.
 */
import * as xero from './xero.js'
import * as sageBca from './sage_bca.js'
import { LedgerError } from './http.js'
import { open, seal } from './tokenBox.js'
import { refreshTokens } from './oauth.js'

export const ADAPTERS = { xero, sage_bca: sageBca }
const RENEW_BEFORE_MS = 120_000

const deps0 = (deps = {}) => ({ fetch: deps.fetch || globalThis.fetch, now: deps.now || (() => Date.now()), adapters: deps.adapters || ADAPTERS })

async function rpc(ctx, fn, args) {
  const res = await ctx.rpc(fn, args)
  if (res.error) throw new Error(`${fn}: ${res.error.message}`)
  return res.data
}

/** Open (and if needed renew) the connection's sign-in. Marks the connection for reconnecting when refused. */
export async function access(ctx, info, deps = {}) {
  const d = deps0(deps)
  const conn = info.connection
  const key = ctx.env('LEDGER_TOKEN_KEY')
  if (!info.token_box) {
    await rpc(ctx, 'ae_w_connection_problem', { p_connection: conn.id, p_message: 'No stored sign-in' })
    throw new LedgerError('auth', 'The ledger connection has no stored sign-in')
  }
  let tokens = await open(info.token_box, key)
  const expires = Date.parse(tokens.expires_at || info.token_expires_at || '') || 0
  if (expires - d.now() < RENEW_BEFORE_MS) {
    try {
      tokens = await refreshTokens(conn.provider, ctx.env, tokens.refresh_token, d.fetch, d.now)
    } catch (err) {
      if (err instanceof LedgerError && err.kind === 'auth') {
        await rpc(ctx, 'ae_w_connection_problem', { p_connection: conn.id, p_message: err.message })
      }
      throw err
    }
    await rpc(ctx, 'ae_w_token_save', { p_connection: conn.id, p_token_box: await seal(tokens, key), p_expires_at: tokens.expires_at })
  }
  return { token: tokens.access_token, orgId: conn.ledger_org_id }
}

const result = (ctx, schema, record, outcome, extra = {}) => rpc(ctx, 'ae_w_send_result', {
  p_schema: schema, p_record: record, p_outcome: outcome, p_code: extra.code ?? null, p_message: extra.message ?? null,
  p_ledger_id: extra.ledgerId ?? null, p_ledger_number: extra.ledgerNumber ?? null, p_contact: extra.contact ?? null, p_detail: extra.detail ?? null,
})

/** One queued record: find or create the contact (A5), send it, record the outcome. */
export async function sendRecord(payload, ctx, deps = {}) {
  const d = deps0(deps)
  const schema = payload?.schema === 'sim' ? 'sim' : 'public'
  const record = payload?.record_id
  if (!record) return { error: 'record_id is missing from the payload' }
  const info = await rpc(ctx, 'ae_w_send_context', { p_schema: schema, p_record: record })
  if (info?.skip) return { processed: 0, skipped: info.skip }
  const adapter = d.adapters[info.connection?.provider]
  if (!adapter) return { processed: 0, skipped: 'not_a_live_ledger' }

  try {
    const conn = await access(ctx, info, d)
    let contact = null
    if (info.record_kind !== 'journal') {
      contact = info.client?.link?.id ? info.client.link : null
      if (!contact) {
        const found = await adapter.findContacts(conn, info.client.name, d.fetch)
        if (found.length > 1) {
          await result(ctx, schema, record, 'failed', {
            code: 'contact_choice_needed',
            message: 'Several ledger contacts have this client\'s name. Choose the ledger contact on the client\'s page.',
            detail: { candidates: found.slice(0, 20) },
          })
          return { processed: 1, status: 'failed' }
        }
        contact = found[0] || await adapter.createContact(conn, info.client, d.fetch)
      }
    }
    const sent = await adapter.sendDocument(conn, info, contact?.id, d.fetch)
    await result(ctx, schema, record, 'sent', { ledgerId: sent.id, ledgerNumber: sent.number, contact })
    return { processed: 1, status: 'sent' }
  } catch (err) {
    if (err instanceof LedgerError && err.kind === 'auth') return { processed: 0, status: 'needs_reconnect' }
    if (err instanceof LedgerError && err.kind === 'refused') {
      await result(ctx, schema, record, 'failed', { code: 'ledger_refused', message: `The ledger refused it: ${err.message}`, detail: err.detail ? { ledger: err.detail } : null })
      return { processed: 1, status: 'failed' }
    }
    const out = await result(ctx, schema, record, 'retry', { code: 'ledger_unavailable', message: err.message })
    if (out && out.final === false) return { error: `Will try again: ${err.message}` }
    return { processed: 1, status: 'failed' }
  }
}

/** Read payments or spend for one live connection and apply them. */
export async function readConnection(schema, connectionId, kind, ctx, deps = {}) {
  const d = deps0(deps)
  const info = await rpc(ctx, 'ae_w_read_context', { p_schema: schema, p_connection: connectionId, p_kind: kind })
  if (info?.skip) return { skipped: info.skip }
  const adapter = d.adapters[info.connection?.provider]
  if (!adapter) return { skipped: 'not_a_live_ledger' }
  const conn = await access(ctx, info, d)
  if (kind === 'payments') {
    const items = await adapter.readPayments(conn, info.invoices || [], info.since, d.fetch)
    return rpc(ctx, 'ae_w_apply_payments', { p_schema: schema, p_connection: connectionId, p_items: items })
  }
  const spend = await adapter.readSpend(conn, info.tracking || [], info.since, d.fetch)
  return rpc(ctx, 'ae_w_apply_spend', { p_schema: schema, p_connection: connectionId, p_items: spend.items, p_done: spend.done })
}

/** Read every connection in `list` ({ schema, connection_id, provider }); one failing ledger does not stop the rest. */
export async function readMany(list, kinds, ctx, deps = {}) {
  let done = 0
  const problems = []
  for (const item of list || []) {
    try {
      if (item.provider === 'practice') {
        await rpc(ctx, 'ae_w_practice_read', { p_connection: item.connection_id })
      } else {
        for (const kind of kinds) await readConnection(item.schema, item.connection_id, kind, ctx, deps)
      }
      done += 1
    } catch (err) {
      problems.push(`${item.connection_id}: ${err.message}`)
      ctx.log?.(`[accounting] read ${kinds.join('+')} failed for ${item.connection_id}: ${err.message}`)
    }
  }
  return problems.length && done === 0 ? { error: problems.join('; '), processed: 0 } : { processed: done, problems: problems.length }
}
