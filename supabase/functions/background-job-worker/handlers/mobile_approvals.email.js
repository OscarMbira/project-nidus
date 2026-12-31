/**
 * v1370 — handler for `mobile_approvals.email`: one approval email with a link to the phone approval page (M3, M15).
 * Payload: { to, subject, body, path }. The link is <SITE_URL><path>; the person signs in normally (M12).
 */
import { buildNoticeEmail } from '../email.js'

const looksLikeEmail = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || '').trim())

export function emailBody(body, link) {
  return `${String(body || '').trim()}\n\nOpen it here (sign in if asked): ${link}`
}

export async function handle(payload, ctx) {
  const to = String(payload?.to || '').trim()
  const subject = String(payload?.subject || '').trim()
  if (!looksLikeEmail(to) || !subject) return { error: 'Approval email needs to and subject' }
  const site = String(ctx.env('SITE_URL') || '').replace(/\/$/, '')
  if (!site) return { error: 'SITE_URL is not set for the worker, so the approval link cannot be built' }
  const message = buildNoticeEmail({ subject, body: emailBody(payload.body, `${site}${payload.path || ''}`) })
  const res = await ctx.invokeFunction('send-email', { to, subject: message.subject, html: message.html })
  if (!res.ok || res.data?.success === false) {
    return { error: `send-email returned ${res.status}: ${res.data?.error || 'no detail'}` }
  }
  return { processed: 1 }
}
