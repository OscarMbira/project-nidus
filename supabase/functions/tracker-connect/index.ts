/**
 * v1375 — tracker-connect: sign in to Jira Cloud, enter an Azure DevOps personal access token, and fetch the
 * tracker's projects, item types and statuses. POST { action: 'start' | 'callback' | 'pat' | 'targets', ... } with
 * the signed-in person's session (JWT verified here). Logic: _shared/tracker/connect.js.
 * Secrets: TRACKER_TOKEN_KEY, TRACKER_REDIRECT_URL (optional TRACKER_REDIRECT_URL_PLANNER), TRACKER_JIRA_CLIENT_ID / _SECRET (optional TRACKER_JIRA_SCOPES).
 * Tokens never reach the browser.
 */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'
import { json, preflight } from '../_shared/http.ts'
import { handleTrackerConnect } from '../_shared/tracker/connect.js'

const url = Deno.env.get('SUPABASE_URL') ?? ''
const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? ''
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''

Deno.serve(async (req: Request) => {
  const pre = preflight(req)
  if (pre) return pre
  if (req.method !== 'POST') return json(req, 405, { error: 'Method not allowed' })

  const header = req.headers.get('authorization') || ''
  const token = header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : ''
  if (!token || token === anonKey) return json(req, 401, { ok: false, reason: 'not_signed_in' })
  const auth = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data: who, error: whoError } = await auth.auth.getUser(token)
  if (whoError || !who?.user) return json(req, 401, { ok: false, reason: 'not_signed_in' })

  let body: unknown = null
  try {
    body = await req.json()
  } catch {
    return json(req, 400, { ok: false, reason: 'bad_request' })
  }

  const userDb = createClient(url, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const adminDb = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })

  const result = await handleTrackerConnect(body, {
    userRpc: (fn: string, args: Record<string, unknown>) => userDb.rpc(fn, args),
    adminRpc: (fn: string, args: Record<string, unknown>) => adminDb.rpc(fn, args),
    authUserId: who.user.id,
    env: (name: string) => Deno.env.get(name) ?? undefined,
  })
  if (result.status >= 500) console.error('[tracker-connect]', JSON.stringify(result.body))
  return json(req, result.status, result.body)
})
