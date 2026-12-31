/** v1371 — client portal email handler. */
import { describe, expect, it, vi } from 'vitest'
import { handlers } from '../handlers/index.js'
import { emailBody } from '../handlers/portal.email.js'

const okSend = () => vi.fn(async () => ({ ok: true, status: 200, data: { success: true } }))

describe('portal.email', () => {
  const handler = handlers['portal.email']

  it('is registered', () => {
    expect(handler).toBeTruthy()
  })

  it('adds the portal link when a path is given', async () => {
    const ctx = { env: (k) => ({ SITE_URL: 'https://app.nidus.example/' })[k], invokeFunction: okSend() }
    const out = await handler.handle({ to: 'client.director@company.example', subject: 'You are invited', body: 'Open your link.', path: '/portal/example-roads?t=abc' }, ctx)
    expect(out).toEqual({ processed: 1 })
    const [fn, msg] = ctx.invokeFunction.mock.calls[0]
    expect(fn).toBe('send-email')
    expect(msg.html).toContain('https://app.nidus.example/portal/example-roads?t=abc')
  })

  it('sends a code email without a link and without SITE_URL', async () => {
    const ctx = { env: () => undefined, invokeFunction: okSend() }
    expect(await handler.handle({ to: 'a@b.example', subject: 'Your code: 123456', body: 'Your sign-in code is 123456.' }, ctx)).toEqual({ processed: 1 })
    expect(emailBody('Hi', '')).toBe('Hi')
    expect(emailBody('Hi', 'https://l')).toBe('Hi\n\nOpen the portal: https://l')
  })

  it('fails without SITE_URL for a link, with a bad address, or when sending fails', async () => {
    expect((await handler.handle({ to: 'a@b.example', subject: 's', body: 'b', path: '/portal/x' }, { env: () => undefined })).error).toMatch(/SITE_URL/)
    expect((await handler.handle({ to: 'nope', subject: 's' }, { env: () => 'x' })).error).toMatch(/needs to/)
    const ctx = { env: () => undefined, invokeFunction: vi.fn(async () => ({ ok: false, status: 500, data: { error: 'down' } })) }
    expect((await handler.handle({ to: 'a@b.example', subject: 's', body: 'b' }, ctx)).error).toMatch(/500/)
  })
})
