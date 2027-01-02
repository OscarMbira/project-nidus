/**
 * v1375 — tracker-hook: Jira webhooks and Azure DevOps service hooks call this address
 * (…/functions/v1/tracker-hook?p=jira|ado&s=<secret>). Deploy with --no-verify-jwt: trackers send no Supabase
 * session. The secret identifies the project link (only its SHA-256 is stored); the call is only a hint — the
 * background worker reads the item through the tracker's API before anything changes. Logic: _shared/tracker/connect.js.
 */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'
import { handleTrackerHook } from '../_shared/tracker/connect.js'

const url = Deno.env.get('SUPABASE_URL') ?? ''
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
const MAX_BODY = 512 * 1024

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return new Response('ok', { status: 200 })
  const q = new URL(req.url).searchParams
  let body: unknown = null
  try {
    const text = await req.text()
    if (text.length <= MAX_BODY) body = JSON.parse(text)
  } catch {
    body = null
  }
  const adminDb = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const result = await handleTrackerHook(
    { provider: q.get('p') || '', secret: q.get('s') || '', body },
    { adminRpc: (fn: string, args: Record<string, unknown>) => adminDb.rpc(fn, args) },
  )
  if (result.status >= 500) console.error('[tracker-hook] could not record the call')
  return new Response(JSON.stringify(result.body), { status: result.status, headers: { 'Content-Type': 'application/json' } })
})
