/**
 * v1374 — the ledger-connect Edge Function's logic (kept host-neutral so it can be unit-tested).
 *   start    { connection_id }  → { url }   signed-in PMO admin / Finance; public.ae_connect_begin checks who
 *   callback { code, state }    → { ok, connection_id, reference, requeued, lists, base_currency }
 *                                  the Platform page billing/accounting/connected posts what the ledger returned;
 *                                  the state must belong to the same signed-in person (public.ae_connect_complete)
 *   lists    { connection_id }  → { ok, saved }   fetch the ledger's accounts, tax rates and tracking codes again
 * userRpc runs as the signed-in person; adminRpc as the service role (only for ae_connect_* / ae_lists_save /
 * ae_w_token_save / ae_w_connection_problem). Tokens are sealed with LEDGER_TOKEN_KEY before they are stored.
 */
import { ADAPTERS, access } from './ledgerJob.js'
import { LedgerError } from './http.js'
import { authorizeUrl, exchangeCode } from './oauth.js'
import { seal } from './tokenBox.js'

const fail = (status, code, error) => ({ status, body: { ok: false, reason: code, error } })

async function saveLists(adapter, conn, connectionId, adminRpc, fetchFn) {
  const lists = await adapter.lists(conn, fetchFn)
  const saved = await adminRpc('ae_lists_save', { p_connection: connectionId, p_lists: lists })
  if (saved.error) throw new Error(`ae_lists_save: ${saved.error.message}`)
  return saved.data?.saved ?? lists.length
}

export async function handleLedgerConnect(body, { userRpc, adminRpc, authUserId, env, fetch: fetchFn = globalThis.fetch, now }) {
  const action = body?.action
  try {
    if (action === 'start') {
      if (!body.connection_id) return fail(400, 'bad_request', 'connection_id is required')
      const res = await userRpc('ae_connect_begin', { p_connection: body.connection_id })
      if (res.error) return fail(500, 'internal', res.error.message)
      if (!res.data?.ok) return { status: 200, body: res.data }
      return { status: 200, body: { ok: true, url: authorizeUrl(res.data.provider, env, res.data.state) } }
    }

    if (action === 'callback') {
      const state = String(body.state || '')
      const provider = state.split('.')[0]
      const adapter = ADAPTERS[provider]
      if (!body.code || !adapter) return fail(400, 'state_invalid', 'The sign-in link is not valid. Start again from Connections.')
      const tokens = await exchangeCode(provider, env, String(body.code), fetchFn, now)
      const org = await adapter.organisation({ token: tokens.access_token }, fetchFn)
      const box = await seal(tokens, env('LEDGER_TOKEN_KEY'))
      const done = await adminRpc('ae_connect_complete', {
        p_state: state, p_auth: authUserId, p_ledger_org_id: org.ledger_org_id, p_ledger_org_name: org.ledger_org_name,
        p_base_currency: org.base_currency, p_token_box: box, p_expires_at: tokens.expires_at,
      })
      if (done.error) return fail(500, 'internal', done.error.message)
      if (!done.data?.ok) return { status: 200, body: done.data }
      let lists = 0
      try {
        lists = await saveLists(adapter, { token: tokens.access_token, orgId: org.ledger_org_id }, done.data.connection_id, adminRpc, fetchFn)
      } catch (err) {
        // Signed in; the lists can be fetched again from Connections.
        return { status: 200, body: { ...done.data, lists: 0, lists_error: err.message, base_currency: org.base_currency } }
      }
      return { status: 200, body: { ...done.data, lists, base_currency: org.base_currency } }
    }

    if (action === 'lists') {
      if (!body.connection_id) return fail(400, 'bad_request', 'connection_id is required')
      const can = await userRpc('ae_connection_can_manage', { p_connection: body.connection_id })
      if (can.error) return fail(500, 'internal', can.error.message)
      if (!can.data?.ok) return { status: 200, body: can.data }
      const info = await adminRpc('ae_connect_context', { p_connection: body.connection_id, p_auth: authUserId })
      if (info.error) return fail(500, 'internal', info.error.message)
      if (!info.data?.ok) return { status: 200, body: info.data }
      const adapter = ADAPTERS[info.data.connection.provider]
      if (!adapter) return fail(400, 'provider_no_sign_in', 'This connection has no ledger lists')
      const ctx = { rpc: adminRpc, env }
      const conn = await access(ctx, info.data, { fetch: fetchFn, now })
      const saved = await saveLists(adapter, conn, body.connection_id, adminRpc, fetchFn)
      return { status: 200, body: { ok: true, saved } }
    }

    return fail(400, 'bad_request', 'Unknown action')
  } catch (err) {
    if (err instanceof LedgerError) {
      const reason = err.kind === 'auth' ? 'ledger_refused_sign_in' : err.kind === 'retry' ? 'ledger_unavailable' : 'ledger_refused'
      return { status: 200, body: { ok: false, reason, error: err.message } }
    }
    return fail(500, 'internal', err?.message || String(err))
  }
}
