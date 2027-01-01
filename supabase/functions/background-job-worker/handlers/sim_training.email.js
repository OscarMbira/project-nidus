/**
 * v1373 — handler for `sim_training.email`: one Simulator training email (instructor / seat invitation, assignment
 * and certificate notices, renewal reminders, weekly digest).
 * Payload: { to, subject, body, path? }. With a path, the link <SIMULATOR_SITE_URL><path> is added under the text
 * (SITE_URL when the Simulator address is not set). Invitation paths carry the personal token; it lives only in this
 * queued payload (no client access).
 */
import { buildNoticeEmail } from '../email.js'

const looksLikeEmail = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || '').trim())

export function emailBody(body, link) {
  const text = String(body || '').trim()
  return link ? `${text}\n\nOpen: ${link}` : text
}

export function simulatorLink(ctx, path) {
  if (!path) return ''
  const site = String(ctx.env('SIMULATOR_SITE_URL') || ctx.env('SITE_URL') || '').replace(/\/$/, '')
  return site ? `${site}${path}` : null
}

export async function handle(payload, ctx) {
  const to = String(payload?.to || '').trim()
  const subject = String(payload?.subject || '').trim()
  if (!looksLikeEmail(to) || !subject) return { error: 'Training email needs to and subject' }
  const link = simulatorLink(ctx, payload?.path)
  if (link === null) return { error: 'SIMULATOR_SITE_URL is not set for the worker, so the link cannot be built' }
  const message = buildNoticeEmail({ subject, body: emailBody(payload.body, link) })
  const res = await ctx.invokeFunction('send-email', { to, subject: message.subject, html: message.html })
  if (!res.ok || res.data?.success === false) {
    return { error: `send-email returned ${res.status}: ${res.data?.error || 'no detail'}` }
  }
  return { processed: 1 }
}
