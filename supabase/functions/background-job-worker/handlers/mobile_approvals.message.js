/* global URLSearchParams, AbortController, setTimeout, clearTimeout, btoa */
/**
 * v1370 — handler for `mobile_approvals.message`: sends one queued WhatsApp or SMS approval message through the
 * message provider (Twilio first, M4) and records the result. Queued by public.ma_queue_message (SQL v1718).
 *
 * Reads and writes only through the service-role functions public.ma_message_context / public.ma_message_result
 * (SQL v1719). A failed WhatsApp message falls back to SMS once, in the database (M3).
 * Test mode: when the provider row has test_mode on, or the TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN secrets are not
 * set, nothing is sent and the message is recorded as 'test'. Secrets are Edge Function secrets only.
 * Links: <SITE_URL><path>. WhatsApp uses the approved template (ContentSid) with variables 1 type, 2 reference,
 * 3 project code, 4 link (code messages: 1 code); SMS sends the short text (no title, M6).
 */
export const TIMEOUT_MS = 15_000

export function linkFor(siteUrl, path) {
  if (!path) return ''
  return `${String(siteUrl || '').replace(/\/$/, '')}${path}`
}

/** The form fields Twilio's Messages API needs for one message. */
export function twilioForm(info, siteUrl) {
  const vars = info.vars || {}
  const link = linkFor(siteUrl, vars.path)
  const provider = info.provider || {}
  const form = new URLSearchParams()
  if (info.channel === 'whatsapp') {
    form.set('To', `whatsapp:${info.to}`)
    form.set('From', `whatsapp:${provider.whatsapp_from || ''}`)
    if (provider.template) {
      form.set('ContentSid', provider.template)
      const contentVars = info.kind === 'code'
        ? { 1: String(vars.code || '') }
        : { 1: String(vars.type || ''), 2: String(vars.ref || ''), 3: String(vars.project || ''), 4: link }
      form.set('ContentVariables', JSON.stringify(contentVars))
    } else {
      form.set('Body', String(info.body || '').replace(/\{link\}/g, link))
    }
  } else {
    form.set('To', info.to)
    form.set('From', provider.sms_from || '')
    form.set('Body', String(info.body || '').replace(/\{link\}/g, link))
  }
  if (provider.status_callback_url) form.set('StatusCallback', provider.status_callback_url)
  return form
}

/** Why the message cannot be sent with these settings (null when it can). */
export function settingsProblem(info) {
  const p = info.provider || {}
  if (info.channel === 'whatsapp' && !p.whatsapp_from) return 'no WhatsApp sender is set in Admin'
  if (info.channel === 'sms' && !p.sms_from) return 'no SMS sender is set in Admin'
  return null
}

export async function handle(payload, ctx, options = {}) {
  const fetchFn = options.fetch || globalThis.fetch
  const messageId = payload?.message_id
  if (!messageId) return { error: 'message_id is missing from the payload' }

  const res = await ctx.rpc('ma_message_context', { p_message_id: messageId })
  if (res.error) return { error: `ma_message_context: ${res.error.message}` }
  const info = res.data
  if (!info) return { processed: 0, skipped: 'message not found' }
  if (info.status !== 'queued') return { processed: 0, skipped: `already ${info.status}` }

  const record = async (status, providerId = null, error = null) => {
    const out = await ctx.rpc('ma_message_result', { p_message_id: messageId, p_status: status, p_provider_id: providerId, p_error: error })
    if (out.error) throw new Error(`ma_message_result: ${out.error.message}`)
    return out.data || {}
  }

  const sid = ctx.env('TWILIO_ACCOUNT_SID')
  const token = ctx.env('TWILIO_AUTH_TOKEN')
  if (info.provider?.test_mode !== false || !sid || !token) {
    await record('test', null, null)
    return { processed: 1, test: true }
  }
  const problem = settingsProblem(info)
  if (problem) {
    const out = await record('failed', null, `Not sent: ${problem}`)
    return { processed: 1, failed: true, fallback_queued: Boolean(out.fallback_queued) }
  }

  const siteUrl = ctx.env('SITE_URL')
  if (!siteUrl && info.kind !== 'code') return { error: 'SITE_URL is not set for the worker, so the approval link cannot be built' }

  let reply
  let body = {}
  try {
    const controller = typeof AbortController === 'function' ? new AbortController() : null
    const timer = controller ? setTimeout(() => controller.abort(), TIMEOUT_MS) : null
    reply = await fetchFn(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${btoa(`${sid}:${token}`)}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: twilioForm(info, siteUrl).toString(),
      signal: controller?.signal,
    })
    if (timer) clearTimeout(timer)
    body = await reply.json().catch(() => ({}))
  } catch (err) {
    // Network trouble: retry with the queue's back-off; the message stays queued.
    return { error: `Message provider not reached: ${err?.message || err}` }
  }

  if (reply.status >= 500 || reply.status === 429) {
    return { error: `Message provider busy (${reply.status}); will retry` }
  }
  if (!reply.ok) {
    const out = await record('failed', null, `${reply.status} ${body?.code || ''} ${body?.message || ''}`.trim())
    return { processed: 1, failed: true, fallback_queued: Boolean(out.fallback_queued) }
  }
  await record('sent', body?.sid || null, null)
  return { processed: 1, provider_message_id: body?.sid || null }
}
