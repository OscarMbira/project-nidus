/** v1370 — approvals on the move: WhatsApp / SMS, phone notification and email handlers. */
import { describe, expect, it, vi } from 'vitest'
import { handlers } from '../handlers/index.js'
import { linkFor, settingsProblem, twilioForm } from '../handlers/mobile_approvals.message.js'
import { pushPayload } from '../handlers/mobile_approvals.push.js'
import { emailBody } from '../handlers/mobile_approvals.email.js'

const PROVIDER = { provider: 'twilio', test_mode: false, whatsapp_from: '+442079460100', sms_from: 'NIDUS', template: 'HX123', status_callback_url: 'https://project.example/functions/v1/messaging-status' }
const WA = {
  id: 'm1', status: 'queued', channel: 'whatsapp', kind: 'waiting', to: '+442079460123',
  body: 'Approval needed: Change request CR-0007 (PRJ-01). Open: {link}',
  vars: { type: 'change request', ref: 'CR-0007', project: 'PRJ-01', path: '/platform/phone-approvals/change_request/CR-0007' },
  provider: PROVIDER,
}
const SECRETS = { TWILIO_ACCOUNT_SID: 'AC1', TWILIO_AUTH_TOKEN: 'tok', SITE_URL: 'https://app.nidus.example/' }

function ctxFor(info, env = SECRETS, result = {}) {
  return {
    rpc: vi.fn(async (fn) => ({ data: fn === 'ma_message_context' ? info : result, error: null })),
    env: (k) => env[k],
    log: vi.fn(),
  }
}
const reply = (status, body = {}) => ({ ok: status >= 200 && status < 300, status, json: async () => body })

describe('mobile_approvals.message', () => {
  const handler = handlers['mobile_approvals.message']

  it('is registered with the other three handlers', () => {
    expect(handlers['mobile_approvals.message']).toBeTruthy()
    expect(handlers['mobile_approvals.push']).toBeTruthy()
    expect(handlers['mobile_approvals.email']).toBeTruthy()
  })

  it('builds the WhatsApp template form: type, reference, project code and link — never a title (M6)', () => {
    const form = twilioForm(WA, 'https://app.nidus.example/')
    expect(form.get('To')).toBe('whatsapp:+442079460123')
    expect(form.get('From')).toBe('whatsapp:+442079460100')
    expect(form.get('ContentSid')).toBe('HX123')
    expect(JSON.parse(form.get('ContentVariables'))).toEqual({
      1: 'change request', 2: 'CR-0007', 3: 'PRJ-01', 4: 'https://app.nidus.example/platform/phone-approvals/change_request/CR-0007',
    })
    expect(form.get('StatusCallback')).toBe(PROVIDER.status_callback_url)
  })

  it('builds an SMS with the link filled in', () => {
    const form = twilioForm({ ...WA, channel: 'sms' }, 'https://app.nidus.example')
    expect(form.get('To')).toBe('+442079460123')
    expect(form.get('From')).toBe('NIDUS')
    expect(form.get('Body')).toBe('Approval needed: Change request CR-0007 (PRJ-01). Open: https://app.nidus.example/platform/phone-approvals/change_request/CR-0007')
    expect(linkFor('https://x.example/', '/a')).toBe('https://x.example/a')
  })

  it('sends a code message with only the code variable', () => {
    const form = twilioForm({ ...WA, kind: 'code', vars: { code: '123456' } }, '')
    expect(JSON.parse(form.get('ContentVariables'))).toEqual({ 1: '123456' })
  })

  it('records test without sending when test mode is on or the secrets are missing', async () => {
    const fetch = vi.fn()
    const ctx = ctxFor({ ...WA, provider: { ...PROVIDER, test_mode: true } })
    expect(await handler.handle({ message_id: 'm1' }, ctx, { fetch })).toEqual({ processed: 1, test: true })
    expect(ctx.rpc).toHaveBeenLastCalledWith('ma_message_result', { p_message_id: 'm1', p_status: 'test', p_provider_id: null, p_error: null })
    const ctx2 = ctxFor(WA, { SITE_URL: 'https://app.nidus.example' })
    expect((await handler.handle({ message_id: 'm1' }, ctx2, { fetch })).test).toBe(true)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('posts to the provider with basic auth and records the provider id', async () => {
    const fetch = vi.fn(async () => reply(201, { sid: 'SM9', status: 'queued' }))
    const ctx = ctxFor(WA)
    const out = await handler.handle({ message_id: 'm1' }, ctx, { fetch })
    expect(out).toEqual({ processed: 1, provider_message_id: 'SM9' })
    const [url, init] = fetch.mock.calls[0]
    expect(url).toBe('https://api.twilio.com/2010-04-01/Accounts/AC1/Messages.json')
    expect(init.headers.Authorization).toBe(`Basic ${btoa('AC1:tok')}`)
    expect(ctx.rpc).toHaveBeenLastCalledWith('ma_message_result', { p_message_id: 'm1', p_status: 'sent', p_provider_id: 'SM9', p_error: null })
  })

  it('records a refused message as failed (the database queues the SMS fallback) and retries a busy provider', async () => {
    const ctx = ctxFor(WA, SECRETS, { ok: true, fallback_queued: true })
    const out = await handler.handle({ message_id: 'm1' }, ctx, { fetch: vi.fn(async () => reply(400, { code: 63016, message: 'Outside the window' })) })
    expect(out).toEqual({ processed: 1, failed: true, fallback_queued: true })
    expect(ctx.rpc).toHaveBeenLastCalledWith('ma_message_result', expect.objectContaining({ p_status: 'failed', p_error: '400 63016 Outside the window' }))
    const busy = await handler.handle({ message_id: 'm1' }, ctxFor(WA), { fetch: vi.fn(async () => reply(503)) })
    expect(busy.error).toMatch(/busy/)
    const down = await handler.handle({ message_id: 'm1' }, ctxFor(WA), { fetch: vi.fn(async () => { throw new Error('offline') }) })
    expect(down.error).toMatch(/not reached/)
  })

  it('skips messages that are no longer queued and fails without a sender', async () => {
    expect(await handler.handle({ message_id: 'm1' }, ctxFor({ ...WA, status: 'sent' }), { fetch: vi.fn() })).toEqual({ processed: 0, skipped: 'already sent' })
    expect(settingsProblem({ ...WA, provider: { ...PROVIDER, whatsapp_from: null } })).toMatch(/WhatsApp sender/)
    expect((await handler.handle({}, ctxFor(WA))).error).toMatch(/message_id/)
  })
})

describe('mobile_approvals.push', () => {
  const handler = handlers['mobile_approvals.push']
  const env = { VAPID_PUBLIC_KEY: 'pub', VAPID_PRIVATE_KEY: 'priv', VAPID_SUBJECT: 'mailto:ops@nidus.example' }
  const targets = [{ endpoint: 'https://push.example/1', p256dh: 'k1', auth: 'a1' }, { endpoint: 'https://push.example/2', p256dh: 'k2', auth: 'a2' }]
  const ctxPush = () => ({
    rpc: vi.fn(async (fn) => ({ data: fn === 'ma_push_targets' ? targets : null, error: null })),
    env: (k) => env[k],
    log: vi.fn(),
  })

  it('carries the approval link for the service worker', () => {
    expect(JSON.parse(pushPayload({ title: 'Approval needed', body: 'x', path: '/platform/phone-approvals/mandate/M-1', tag: 't' })))
      .toEqual({ title: 'Approval needed', body: 'x', tag: 't', data: { url: '/platform/phone-approvals/mandate/M-1' } })
  })

  it('sends to every device and removes an expired subscription', async () => {
    const webPush = {
      setVapidDetails: vi.fn(),
      sendNotification: vi.fn(async (sub) => { if (sub.endpoint.endsWith('/2')) throw Object.assign(new Error('gone'), { statusCode: 410 }) }),
    }
    const ctx = ctxPush()
    const out = await handler.handle({ auth_user_id: 'u1', title: 'T', body: 'B', path: '/p' }, ctx, { webPush })
    expect(out).toEqual({ processed: 1, removed: 1, failed: 0 })
    expect(webPush.setVapidDetails).toHaveBeenCalledWith('mailto:ops@nidus.example', 'pub', 'priv')
    expect(ctx.rpc).toHaveBeenCalledWith('ma_push_remove', { p_endpoint: 'https://push.example/2' })
  })

  it('skips without keys and retries when every device fails', async () => {
    const noKeys = { rpc: vi.fn(), env: () => undefined }
    expect((await handler.handle({ auth_user_id: 'u1' }, noKeys)).skipped).toMatch(/not set up/)
    const webPush = { setVapidDetails: vi.fn(), sendNotification: vi.fn(async () => { throw Object.assign(new Error('x'), { statusCode: 500 }) }) }
    expect((await handler.handle({ auth_user_id: 'u1' }, ctxPush(), { webPush })).error).toMatch(/failed on 2/)
  })
})

describe('mobile_approvals.email', () => {
  const handler = handlers['mobile_approvals.email']

  it('sends the email with the sign-in link', async () => {
    const ctx = { env: (k) => ({ SITE_URL: 'https://app.nidus.example/' })[k], invokeFunction: vi.fn(async () => ({ ok: true, status: 200, data: { success: true } })) }
    const out = await handler.handle({ to: 'head.of.finance@company.example', subject: 'Approval needed: Mandate M-1', body: 'Mandate M-1 is waiting.', path: '/platform/phone-approvals/mandate/M-1' }, ctx)
    expect(out).toEqual({ processed: 1 })
    const [fn, msg] = ctx.invokeFunction.mock.calls[0]
    expect(fn).toBe('send-email')
    expect(msg.to).toBe('head.of.finance@company.example')
    expect(msg.html).toContain('https://app.nidus.example/platform/phone-approvals/mandate/M-1')
    expect(emailBody('Hi', 'https://l')).toBe('Hi\n\nOpen it here (sign in if asked): https://l')
  })

  it('fails without SITE_URL or with a bad address', async () => {
    expect((await handler.handle({ to: 'a@b.example', subject: 's', body: 'b', path: '/' }, { env: () => undefined })).error).toMatch(/SITE_URL/)
    expect((await handler.handle({ to: 'nope', subject: 's' }, { env: () => 'x' })).error).toMatch(/needs to/)
  })
})
