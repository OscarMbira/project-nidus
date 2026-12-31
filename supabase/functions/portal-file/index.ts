/**
 * v1371 — Client portal file links (P6). POST { visit, kind: 'evidence'|'report', id, download? } → { url } valid
 * for 5 minutes. Guests have no Supabase sign-in: deploy with --no-verify-jwt; the visit token is the check
 * (public.portal_guest_file_location, service role only). Team members read Storage directly under its policies.
 */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { json, preflight } from '../_shared/http.ts'
import { handlePortalFile } from '../_shared/portal/portalFile.js'

Deno.serve(async (req: Request) => {
  const pre = preflight(req)
  if (pre) return pre
  if (req.method !== 'POST') return json(req, 405, { error: 'Method not allowed' })
  let body: unknown = null
  try {
    body = await req.json()
  } catch {
    return json(req, 400, { error: 'Bad request', code: 'bad_request' })
  }
  const supabase = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', {
    auth: { persistSession: false },
  })
  const result = await handlePortalFile(
    body,
    (fn, args) => supabase.rpc(fn, args),
    async (bucket, path, seconds, fileName) => {
      const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, seconds, fileName ? { download: fileName } : undefined)
      if (error) console.error('portal-file sign failed', error.message)
      return { url: data?.signedUrl }
    },
  )
  return json(req, result.status, result.body)
})
