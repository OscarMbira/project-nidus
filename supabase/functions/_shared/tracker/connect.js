/**
 * v1375 — the tracker-connect and tracker-hook Edge Functions' logic (host-neutral so it can be unit-tested).
 *
 * tracker-connect (signed-in person; JWT checked by the function):
 *   start    { connection_id, app? }                → { ok, url }  Jira: the Atlassian sign-in address (app planner: Planner return page)
 *   callback { code, state, app? }                  → { ok, connection_id, reference, requeued, targets }
 *                                                      the page …/tracker-sync/connected posts what Atlassian returned;
 *                                                      the state must belong to the same signed-in person
 *   pat      { connection_id, token, expires_on }   → { ok, connection_id, reference, requeued, targets }  Azure DevOps
 *   targets  { connection_id, project_id? }         → { ok, saved }  fetch projects, item types, statuses again
 * userRpc runs as the signed-in person (ts_connect_begin / ts_connection_can_refresh check who); adminRpc as the
 * service role (ts_connect_complete, ts_targets_save, ts_w_*). Tokens are sealed with TRACKER_TOKEN_KEY first and
 * never reach the browser.
 *
 * tracker-hook (no sign-in; the secret in the address identifies the project link): a hint that an item changed.
 */
import { ADAPTERS, access, sha256Hex, tokenBox } from './trackerJob.js'
import { TrackerError, basicPat } from './http.js'
import { authorizeUrl, exchangeCode, accessibleSites } from './oauth.js'

const fail = (status, code, error) => ({ status, body: { ok: false, reason: code, error } })

async function saveTargets(connectionId, conn, provider, adminRpc, fetchFn) {
  const list = await ADAPTERS[provider].targets(conn, fetchFn)
  const saved = await adminRpc('ts_targets_save', { p_connection: connectionId, p_targets: list })
  if (saved.error) throw new Error(`ts_targets_save: ${saved.error.message}`)
  return saved.data?.saved ?? list.length
}

async function finish(done, conn, provider, adminRpc, fetchFn) {
  if (done.error) return fail(500, 'internal', done.error.message)
  if (!done.data?.ok) return { status: 200, body: done.data }
  try {
    const targets = await saveTargets(done.data.connection_id, conn, provider, adminRpc, fetchFn)
    return { status: 200, body: { ...done.data, targets } }
  } catch (err) {
    // Connected; the lists can be fetched again with "Refresh projects".
    return { status: 200, body: { ...done.data, targets: 0, targets_error: err.message } }
  }
}

const DATE = /^\d{4}-\d{2}-\d{2}$/

export async function handleTrackerConnect(body, { userRpc, adminRpc, authUserId, env, fetch: fetchFn = globalThis.fetch, now }) {
  const action = body?.action
  try {
    if (action === 'start') {
      if (!body.connection_id) return fail(400, 'bad_request', 'connection_id is required')
      const res = await userRpc('ts_connect_begin', { p_connection: body.connection_id })
      if (res.error) return fail(500, 'internal', res.error.message)
      if (!res.data?.ok) return { status: 200, body: res.data }
      if (res.data.provider !== 'jira_cloud') return fail(400, 'provider_no_sign_in', 'Azure DevOps connects with a personal access token')
      return { status: 200, body: { ok: true, url: authorizeUrl(env, res.data.state, body.app === 'planner' ? 'planner' : 'platform') } }
    }

    if (action === 'callback') {
      const state = String(body.state || '')
      if (!body.code || !state.startsWith('jira_cloud.')) return fail(400, 'state_invalid', 'The sign-in link is not valid. Start again from Tracker sync.')
      const tokens = await exchangeCode(env, String(body.code), fetchFn, now, body.app === 'planner' ? 'planner' : 'platform')
      const sites = await accessibleSites(tokens.access_token, fetchFn)
      const site = sites.find((s) => s.site_id === body.site_id) || sites[0]
      if (!site) return { status: 200, body: { ok: false, reason: 'no_jira_site', error: 'This Atlassian account cannot reach a Jira site.' } }
      const done = await adminRpc('ts_connect_complete', {
        p_state: state, p_auth: authUserId, p_site_id: site.site_id, p_site_name: site.site_name, p_site_url: site.site_url,
        p_token_box: await tokenBox.seal(tokens, env('TRACKER_TOKEN_KEY')), p_expires_at: tokens.expires_at, p_pat_expires_on: null,
      })
      const res = await finish(done, { token: tokens.access_token, site_id: site.site_id, site_url: site.site_url }, 'jira_cloud', adminRpc, fetchFn)
      if (res.body?.ok && sites.length > 1) res.body.other_sites = sites.filter((s) => s !== site).map((s) => s.site_name)
      return res
    }

    if (action === 'pat') {
      if (!body.connection_id) return fail(400, 'bad_request', 'connection_id is required')
      const pat = String(body.token || '').trim()
      if (pat.length < 20 || pat.length > 200) return { status: 200, body: { ok: false, reason: 'token_invalid', error: 'Paste the whole personal access token.' } }
      if (!DATE.test(String(body.expires_on || ''))) return { status: 200, body: { ok: false, reason: 'pat_expiry_invalid', error: 'Enter the token\'s expiry date.' } }
      const begun = await userRpc('ts_connect_begin', { p_connection: body.connection_id })
      if (begun.error) return fail(500, 'internal', begun.error.message)
      if (!begun.data?.ok) return { status: 200, body: begun.data }
      if (begun.data.provider !== 'azure_devops') return fail(400, 'provider_invalid', 'Jira connects by signing in')
      const conn = { basic: basicPat(pat), site_url: begun.data.site_url }
      const site = await ADAPTERS.azure_devops.site(conn, fetchFn)
      const done = await adminRpc('ts_connect_complete', {
        p_state: begun.data.state, p_auth: authUserId, p_site_id: site.site_id, p_site_name: site.site_name, p_site_url: site.site_url,
        p_token_box: await tokenBox.seal({ pat }, env('TRACKER_TOKEN_KEY')), p_expires_at: null, p_pat_expires_on: body.expires_on,
      })
      return finish(done, { ...conn, site_id: site.site_id }, 'azure_devops', adminRpc, fetchFn)
    }

    if (action === 'targets') {
      if (!body.connection_id) return fail(400, 'bad_request', 'connection_id is required')
      const can = await userRpc('ts_connection_can_refresh', { p_connection: body.connection_id, p_project: body.project_id || null })
      if (can.error) return fail(500, 'internal', can.error.message)
      if (!can.data?.ok) return { status: 200, body: can.data }
      const info = await adminRpc('ts_w_connection_context', { p_connection: body.connection_id })
      if (info.error) return fail(500, 'internal', info.error.message)
      if (info.data?.skip || !['connected', 'paused'].includes(info.data?.connection?.status)) {
        return { status: 200, body: { ok: false, reason: 'connection_not_ready' } }
      }
      const provider = info.data.connection.provider
      if (!ADAPTERS[provider]) return fail(400, 'provider_no_sign_in', 'This connection has no tracker lists')
      const conn = await access({ rpc: adminRpc, env }, info.data, { fetch: fetchFn, now })
      const saved = await saveTargets(body.connection_id, conn, provider, adminRpc, fetchFn)
      return { status: 200, body: { ok: true, saved } }
    }

    return fail(400, 'bad_request', 'Unknown action')
  } catch (err) {
    if (err instanceof TrackerError) {
      const reason = err.kind === 'auth' ? 'tracker_refused_sign_in' : err.kind === 'retry' ? 'tracker_unavailable' : 'tracker_refused'
      return { status: 200, body: { ok: false, reason, error: err.message } }
    }
    return fail(500, 'internal', err?.message || String(err))
  }
}

/** What an inbound webhook body says: which item, when, deleted or not. Jira and Azure DevOps shapes. */
export function parseHook(provider, body) {
  if (!body || typeof body !== 'object') return null
  if (provider === 'jira') {
    const id = body.issue?.id
    if (!id) return null
    return { item_id: String(id), updated: String(body.issue?.fields?.updated || body.timestamp || ''), deleted: body.webhookEvent === 'jira:issue_deleted' }
  }
  if (provider === 'ado') {
    const r = body.resource || {}
    const deleted = body.eventType === 'workitem.deleted'
    const id = deleted ? r.id : (r.workItemId ?? r.id)
    if (!id) return null
    return { item_id: String(id), updated: String(r.revisedDate || r.fields?.['System.ChangedDate']?.newValue || r.rev || body.createdDate || ''), deleted }
  }
  return null
}

/** tracker-hook: always answers 200 quickly (a tracker that sees errors may switch the hook off); never says why. */
export async function handleTrackerHook({ provider, secret, body }, { adminRpc }) {
  const hint = parseHook(provider, body)
  if (!secret || !hint) return { status: 200, body: { ok: true } }
  const res = await adminRpc('ts_w_hook_received', {
    p_secret_hash: await sha256Hex(secret), p_item_id: hint.item_id, p_updated: hint.updated.slice(0, 60), p_deleted: hint.deleted,
  })
  if (res.error) return { status: 500, body: { ok: false } }
  return { status: 200, body: { ok: true } }
}
