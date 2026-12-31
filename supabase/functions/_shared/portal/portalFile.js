/**
 * v1371 — core of the portal-file Edge Function (P6): a portal guest's 5-minute link to one evidence file or one
 * published PDF report. Guests have no Supabase sign-in; the visit token is checked by the service-role function
 * public.portal_guest_file_location (SQL v1725), which also checks the file is published on the guest's portal and
 * logs the open (P13). Host-neutral: the caller passes rpc / sign functions.
 */
export const LINK_SECONDS = 300
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const KINDS = new Set(['evidence', 'report'])
const ALLOWED_BUCKETS = new Set(['portal-evidence', 'field-capture-photos', 'local-register-attachments'])

export function readRequest(body) {
  const visit = String(body?.visit || '').trim()
  const kind = String(body?.kind || '').trim()
  const id = String(body?.id || '').trim()
  if (visit.length < 32 || !KINDS.has(kind) || !UUID.test(id)) return null
  return { visit, kind, id, download: body?.download === true }
}

/**
 * @param {object} body  { visit, kind: 'evidence'|'report', id, download? }
 * @param {(fn: string, args: object) => Promise<{data: any, error: any}>} rpc
 * @param {(bucket: string, path: string, seconds: number, fileName: string|null) => Promise<{url?: string, error?: string}>} sign
 * @returns {Promise<{status: number, body: object}>}
 */
export async function handlePortalFile(body, rpc, sign) {
  const req = readRequest(body)
  if (!req) return { status: 400, body: { error: 'Bad request', code: 'bad_request' } }
  const { data, error } = await rpc('portal_guest_file_location', { p_visit: req.visit, p_kind: req.kind, p_id: req.id })
  if (error) return { status: 500, body: { error: 'The file could not be found just now. Please try again.', code: 'internal' } }
  if (!data?.ok) {
    const code = data?.reason || 'not_found'
    return { status: code === 'visit_ended' ? 401 : 404, body: { error: code === 'visit_ended' ? 'Your visit has ended. Please sign in again.' : 'This file is no longer shared.', code } }
  }
  if (!ALLOWED_BUCKETS.has(data.bucket)) {
    return { status: 404, body: { error: 'This file is no longer shared.', code: 'not_found' } }
  }
  const signed = await sign(data.bucket, data.path, LINK_SECONDS, req.download ? data.file_name || 'file' : null)
  if (!signed?.url) return { status: 500, body: { error: 'The file link could not be made. Please try again.', code: 'internal' } }
  return { status: 200, body: { url: signed.url, file_name: data.file_name, mime_type: data.mime_type, expires_in: LINK_SECONDS } }
}
