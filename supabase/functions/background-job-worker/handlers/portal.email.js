/**
 * v1371 — handler for `portal.email`: one client portal email (invitation, sign-in code, sign-off request,
 * reminder, published report, decision to the project manager).
 * Payload: { to, subject, body, path? }. With a path, the link <SITE_URL><path> is added under the text.
 * Invitation paths carry the guest's personal link; it lives only in this queued payload (no client access).
 */
import { buildNoticeEmail } from '../email.js'

const looksLikeEmail = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || '').trim())

export function emailBody(body, link) {
  const text = String(body || '').trim()
  return link ? `${text}\n\nOpen the portal: ${link}` : text
}

export async function handle(payload, ctx) {
  const to = String(payload?.to || '').trim()
  const subject = String(payload?.subject || '').trim()
  if (!looksLikeEmail(to) || !subject) return { error: 'Portal email needs to and subject' }
  let link = ''
  if (payload?.path) {
    const site = String(ctx.env('SITE_URL') || '').replace(/\/$/, '')
    if (!site) return { error: 'SITE_URL is not set for the worker, so the portal link cannot be built' }
    link = `${site}${payload.path}`
  }
  const message = buildNoticeEmail({ subject, body: emailBody(payload.body, link) })
  const res = await ctx.invokeFunction('send-email', { to, subject: message.subject, html: message.html })
  if (!res.ok || res.data?.success === false) {
    return { error: `send-email returned ${res.status}: ${res.data?.error || 'no detail'}` }
  }
  return { processed: 1 }
}
