/* global crypto, TextEncoder */
/**
 * v1375 — what the tracker.* worker handlers do (rule 80). The worker reads and writes only through the
 * service-role functions public.ts_w_* (SQL v1761); tokens are opened here with TRACKER_TOKEN_KEY and Jira tokens
 * are renewed when about to expire. The Simulator practice tracker never comes here (it is delivered in the
 * database, sim.ts_practice_deliver).
 */
import * as jiraCloud from './jira_cloud.js'
import * as azureDevops from './azure_devops.js'
import { TrackerError, basicPat } from './http.js'
import { makeTokenBox } from '../crypto/tokenBox.js'
import { refreshTokens } from './oauth.js'

export const ADAPTERS = { jira_cloud: jiraCloud, azure_devops: azureDevops }
export const tokenBox = makeTokenBox('TRACKER_TOKEN_KEY', 'tracker token')
export const REMOVED_COMMENT = 'Removed from the project plan in Nidus'
const RENEW_BEFORE_MS = 120_000

export const deps0 = (deps = {}) => ({ fetch: deps.fetch || globalThis.fetch, now: deps.now || (() => Date.now()), adapters: deps.adapters || ADAPTERS })

export async function rpc(ctx, fn, args) {
  const res = await ctx.rpc(fn, args)
  if (res.error) throw new Error(`${fn}: ${res.error.message}`)
  return res.data
}

const problem = (ctx, connection, kind, message) =>
  rpc(ctx, 'ts_w_connection_problem', { p_connection: connection, p_kind: kind, p_message: String(message || '').slice(0, 500) })

/**
 * Open (and for Jira renew) a connection's sign-in. info = ts_w_connection_context(...).
 * Returns the adapter's conn object. A refused sign-in marks the connection (needs attention / needs a new token).
 */
export async function access(ctx, info, deps = {}) {
  const d = deps0(deps)
  const c = info.connection
  const key = ctx.env('TRACKER_TOKEN_KEY')
  if (!info.token_box) {
    await problem(ctx, c.id, 'auth', 'No stored sign-in')
    throw new TrackerError('auth', 'The tracker connection has no stored sign-in')
  }
  let tokens = await tokenBox.open(info.token_box, key)
  if (c.provider === 'azure_devops') {
    return { basic: basicPat(tokens.pat), site_url: c.site_url, site_id: c.site_id }
  }
  const expires = Date.parse(tokens.expires_at || info.token_expires_at || '') || 0
  if (expires - d.now() < RENEW_BEFORE_MS) {
    try {
      tokens = await refreshTokens(ctx.env, tokens.refresh_token, d.fetch, d.now)
    } catch (err) {
      if (err instanceof TrackerError && err.kind === 'auth') await problem(ctx, c.id, 'auth', err.message)
      throw err
    }
    await rpc(ctx, 'ts_w_token_save', { p_connection: c.id, p_token_box: await tokenBox.seal(tokens, key), p_expires_at: tokens.expires_at })
  }
  return { token: tokens.access_token, site_id: c.site_id, site_url: c.site_url }
}

const sendResult = (ctx, link, outcome, extra = {}) => rpc(ctx, 'ts_w_send_result', {
  p_link: link, p_outcome: outcome, p_item_id: extra.id ?? null, p_item_key: extra.key ?? null, p_item_url: extra.url ?? null,
  p_message: extra.message ?? null, p_sent: extra.sent ?? null,
})

/** One queued send (T2, T3-4, T4): create / update the item, or add the "removed" comment. */
export async function sendLink(payload, ctx, deps = {}) {
  const d = deps0(deps)
  const linkId = payload?.link_id
  if (!linkId) return { error: 'link_id is missing from the payload' }
  const info = await rpc(ctx, 'ts_w_send_context', { p_link: linkId })
  if (info?.skip) return { processed: 0, skipped: info.skip }
  const adapter = d.adapters[info.connection?.provider]
  if (!adapter) return { processed: 0, skipped: 'not_a_live_tracker' }
  const task = info.task || {}
  const sent = { name: task.name ?? null, start: task.start ?? null, finish: task.finish ?? null }

  try {
    const conn = await access(ctx, info, d)
    if (info.op === 'removed') {
      if (info.link?.item_id) {
        try { await adapter.addComment(conn, info.link.item_id, REMOVED_COMMENT, d.fetch) } catch (err) { if (err.kind !== 'gone') throw err }
      }
      await sendResult(ctx, linkId, 'ok')
    } else if (info.op === 'create' || !info.link?.item_id) {
      const made = await adapter.createItem(conn, info.target, task, d.fetch)
      await sendResult(ctx, linkId, 'ok', { ...made, sent })
    } else {
      try {
        await adapter.updateItem(conn, info.link.item_id, task, info.target, d.fetch)
      } catch (err) {
        if (err instanceof TrackerError && err.kind === 'gone') {
          await sendResult(ctx, linkId, 'gone')
          return { processed: 1, status: 'unlinked' }
        }
        throw err
      }
      await sendResult(ctx, linkId, 'ok', { sent })
    }
    await rpc(ctx, 'ts_w_connection_ok', { p_connection: info.connection.id })
    return { processed: 1, status: 'ok' }
  } catch (err) {
    if (err instanceof TrackerError && err.kind === 'auth') {
      // The link stays waiting; it is sent again once the connection is fixed (ts_requeue_waiting).
      await problem(ctx, info.connection.id, 'auth', err.message)
      return { processed: 0, status: 'needs_reconnect' }
    }
    if (err instanceof TrackerError && (err.kind === 'refused' || err.kind === 'gone')) {
      await sendResult(ctx, linkId, 'failed', { message: `The tracker refused it: ${err.message}` })
      return { processed: 1, status: 'failed' }
    }
    const out = await sendResult(ctx, linkId, 'retry', { message: err.message })
    if (out && out.final === false) return { error: `Will try again: ${err.message}` }
    return { processed: 1, status: 'failed' }
  }
}

/** After a webhook hint: read the item through the API and apply it (the hint itself is never trusted). */
export async function applyOne(payload, ctx, deps = {}) {
  const d = deps0(deps)
  if (!payload?.connection_id || !payload?.item_id) return { error: 'connection_id / item_id are missing from the payload' }
  const info = await rpc(ctx, 'ts_w_connection_context', { p_connection: payload.connection_id })
  if (info?.skip) return { processed: 0, skipped: info.skip }
  if (info.connection.status !== 'connected') return { processed: 0, skipped: `connection_${info.connection.status}` }
  const adapter = d.adapters[info.connection.provider]
  if (!adapter) return { processed: 0, skipped: 'not_a_live_tracker' }
  try {
    const conn = await access(ctx, info, d)
    const item = await adapter.getItem(conn, payload.item_id, d.fetch)
    const res = await rpc(ctx, 'ts_w_apply_items', { p_connection: payload.connection_id, p_items: [item] })
    return { processed: Number(res?.applied) || 0, ...res }
  } catch (err) {
    if (err instanceof TrackerError && err.kind === 'auth') return { processed: 0, status: 'needs_reconnect' }
    throw err
  }
}

/** The backup check of one connection (T4): items updated since the last check, applied in one batch. */
export async function checkConnection(connectionId, ctx, deps = {}) {
  const d = deps0(deps)
  const startedAt = new Date(d.now()).toISOString()
  const info = await rpc(ctx, 'ts_w_check_context', { p_connection: connectionId })
  if (info?.skip) return { skipped: info.skip }
  const adapter = d.adapters[info.connection.provider]
  if (!adapter) return { skipped: 'not_a_live_tracker' }
  try {
    const conn = await access(ctx, info, d)
    const items = await adapter.itemsSince(conn, info.targets || [], info.since, Number(info.limit) || 500, d.fetch, d.now())
    const res = items.length ? await rpc(ctx, 'ts_w_apply_items', { p_connection: connectionId, p_items: items }) : { applied: 0 }
    await rpc(ctx, 'ts_w_check_done', { p_connection: connectionId, p_checked_at: startedAt })
    await rpc(ctx, 'ts_w_connection_ok', { p_connection: connectionId })
    return { read: items.length, ...res }
  } catch (err) {
    if (err instanceof TrackerError && err.kind === 'auth') return { status: 'needs_reconnect' }
    await problem(ctx, connectionId, 'other', err.message)
    throw err
  }
}

/** Check every connection in `list` ({ connection_id }); one failing tracker does not stop the rest. */
export async function checkMany(list, ctx, deps = {}) {
  let done = 0
  const problems = []
  for (const item of list || []) {
    try {
      await checkConnection(item.connection_id, ctx, deps)
      done += 1
    } catch (err) {
      problems.push(`${item.connection_id}: ${err.message}`)
      ctx.log?.(`[tracker] check failed for ${item.connection_id}: ${err.message}`)
    }
  }
  return problems.length && done === 0 ? { error: problems.join('; '), processed: 0 } : { processed: done, problems: problems.length }
}

const hex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
export const newSecret = () => hex(crypto.getRandomValues(new Uint8Array(24)))
export async function sha256Hex(text) {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(text)))))
}

/** The address trackers call; the secret identifies the project link (its hash is stored, never the secret). */
export function hookUrl(env, provider, secret) {
  const root = env('TRACKER_HOOK_URL') || `${String(env('SUPABASE_URL') || '').replace(/\/+$/, '')}/functions/v1/tracker-hook`
  return `${root}?p=${provider === 'azure_devops' ? 'ado' : 'jira'}&s=${secret}`
}

/** tracker.hook: register a project's webhook, or remove one. */
export async function hookAction(payload, ctx, deps = {}) {
  const d = deps0(deps)
  if (payload?.action === 'remove') {
    const info = await rpc(ctx, 'ts_w_connection_context', { p_connection: payload.connection_id })
    const adapter = d.adapters[info?.connection?.provider]
    try {
      if (adapter && info.token_box && payload.hook_id) {
        const conn = await access(ctx, info, d)
        await adapter.removeHook(conn, payload.hook_id, d.fetch)
      }
    } catch (err) {
      // A hook that cannot be removed only sends calls nobody answers; never block a removal on it.
      ctx.log?.(`[tracker] hook removal failed: ${err.message}`)
    }
    if (payload.then_forget) await rpc(ctx, 'ts_w_forget_token', { p_connection: payload.connection_id })
    return { processed: 1, status: 'removed' }
  }

  if (!payload?.project_id) return { error: 'project_id is missing from the payload' }
  const info = await rpc(ctx, 'ts_w_hook_context', { p_project: payload.project_id })
  if (info?.skip) return { processed: 0, skipped: info.skip }
  const adapter = d.adapters[info.connection.provider]
  if (!adapter) return { processed: 0, skipped: 'not_a_live_tracker' }
  const secret = newSecret()
  try {
    const conn = await access(ctx, info, d)
    const made = await adapter.registerHook(conn, info.target, hookUrl(ctx.env, info.connection.provider, secret), d.fetch)
    if (!made.ok) {
      await rpc(ctx, 'ts_w_hook_result', { p_project: payload.project_id, p_state: 'backup_only', p_hook_id: null, p_secret_hash: null,
                                           p_note: `${made.note} Updates arrive with the backup check.` })
      return { processed: 1, status: 'backup_only' }
    }
    await rpc(ctx, 'ts_w_hook_result', { p_project: payload.project_id, p_state: 'active', p_hook_id: made.hook_id,
                                         p_secret_hash: await sha256Hex(secret), p_note: null })
    return { processed: 1, status: 'active' }
  } catch (err) {
    if (err instanceof TrackerError && (err.kind === 'refused' || err.kind === 'auth')) {
      // Not allowed to add webhooks (T4): the project works on the backup check only.
      await rpc(ctx, 'ts_w_hook_result', { p_project: payload.project_id, p_state: 'backup_only', p_hook_id: null, p_secret_hash: null,
                                           p_note: `The tracker did not allow a webhook (${err.message}). Updates arrive with the backup check.` })
      return { processed: 1, status: 'backup_only' }
    }
    throw err
  }
}

/** tracker.renew_hooks: refresh Jira webhooks before they expire. */
export async function renewHooks(ctx, deps = {}) {
  const d = deps0(deps)
  const due = await rpc(ctx, 'ts_w_renew_due', {})
  let done = 0
  const problems = []
  for (const row of due || []) {
    try {
      const info = await rpc(ctx, 'ts_w_hook_context', { p_project: row.project_id })
      if (info?.skip) continue
      const adapter = d.adapters[info.connection.provider]
      const conn = await access(ctx, info, d)
      try {
        await adapter.renewHook(conn, info.target.hook_id, d.fetch)
        await rpc(ctx, 'ts_w_hook_result', { p_project: row.project_id, p_state: 'active', p_hook_id: info.target.hook_id, p_secret_hash: null, p_note: null })
      } catch (err) {
        if (!(err instanceof TrackerError && err.kind === 'gone')) throw err
        // Jira already dropped it: register a new one.
        await hookAction({ action: 'register', project_id: row.project_id }, ctx, d)
      }
      done += 1
    } catch (err) {
      problems.push(`${row.project_id}: ${err.message}`)
    }
  }
  return problems.length && done === 0 ? { error: problems.join('; '), processed: 0 } : { processed: done, problems: problems.length }
}
