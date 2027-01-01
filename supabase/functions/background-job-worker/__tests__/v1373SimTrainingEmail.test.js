/** v1373 — Simulator training email handler. */
import { describe, expect, it, vi } from 'vitest'
import { handlers } from '../handlers/index.js'
import { emailBody, simulatorLink } from '../handlers/sim_training.email.js'

const okSend = () => vi.fn(async () => ({ ok: true, status: 200, data: { success: true } }))

describe('sim_training.email', () => {
  const handler = handlers['sim_training.email']

  it('is registered', () => {
    expect(handler).toBeTruthy()
  })

  it('links to the Simulator address, falling back to SITE_URL', () => {
    expect(simulatorLink({ env: (k) => ({ SIMULATOR_SITE_URL: 'https://sim.nidus.example/', SITE_URL: 'https://app.nidus.example' })[k] }, '/simulator/team/claim?token=t'))
      .toBe('https://sim.nidus.example/simulator/team/claim?token=t')
    expect(simulatorLink({ env: (k) => ({ SITE_URL: 'https://app.nidus.example' })[k] }, '/x')).toBe('https://app.nidus.example/x')
    expect(simulatorLink({ env: () => undefined }, '/x')).toBeNull()
    expect(simulatorLink({ env: () => undefined }, '')).toBe('')
  })

  it('sends the invitation with its link', async () => {
    const ctx = { env: (k) => ({ SIMULATOR_SITE_URL: 'https://sim.nidus.example' })[k], invokeFunction: okSend() }
    const out = await handler.handle({ to: 'learner@training.example', subject: 'You have a Simulator seat', body: 'Claim it.', path: '/simulator/team/claim?token=abc' }, ctx)
    expect(out).toEqual({ processed: 1 })
    const [fn, msg] = ctx.invokeFunction.mock.calls[0]
    expect(fn).toBe('send-email')
    expect(msg.to).toBe('learner@training.example')
    expect(msg.html).toContain('https://sim.nidus.example/simulator/team/claim?token=abc')
    expect(emailBody('Hi', 'https://l')).toBe('Hi\n\nOpen: https://l')
  })

  it('fails without an address for a link, with a bad address, or when sending fails', async () => {
    expect((await handler.handle({ to: 'a@b.example', subject: 's', path: '/x' }, { env: () => undefined })).error).toMatch(/SIMULATOR_SITE_URL/)
    expect((await handler.handle({ to: 'nope', subject: 's' }, { env: () => 'x' })).error).toMatch(/needs to/)
    const ctx = { env: () => undefined, invokeFunction: vi.fn(async () => ({ ok: false, status: 500, data: { error: 'down' } })) }
    expect((await handler.handle({ to: 'a@b.example', subject: 's', body: 'b' }, ctx)).error).toMatch(/500/)
  })
})
