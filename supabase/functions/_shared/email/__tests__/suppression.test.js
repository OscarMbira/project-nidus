// v1360 S1 — outbound email suppression for test recipients.
import { describe, it, expect, vi } from 'vitest'
import { isTestAddress, shouldSuppress, suppressedLogRow } from '../suppression.js'

describe('isTestAddress (same rule as SQL public.e2e_is_test_address)', () => {
  it('accepts reserved test domains in any case and with spaces', () => {
    expect(isTestAddress('e2e.owner@company.example')).toBe(true)
    expect(isTestAddress(' Head.Of.IT@Sub.Company.TEST ')).toBe(true)
    expect(isTestAddress('a@example.com')).toBe(true)
    expect(isTestAddress('a@mail.example.org')).toBe(true)
    expect(isTestAddress('a@x.invalid')).toBe(true)
  })
  it('rejects real domains and empty values', () => {
    expect(isTestAddress('a@company.com')).toBe(false)
    expect(isTestAddress('a@example.company.com')).toBe(false)
    expect(isTestAddress('')).toBe(false)
    expect(isTestAddress(null)).toBe(false)
  })
})

describe('shouldSuppress', () => {
  it('suppresses a test address without asking the database', async () => {
    const db = vi.fn()
    expect(await shouldSuppress('e2e.owner@company.example', db)).toBe(true)
    expect(db).not.toHaveBeenCalled()
  })
  it('follows the database for other addresses', async () => {
    expect(await shouldSuppress('member@company.com', async () => true)).toBe(true)
    expect(await shouldSuppress('member@company.com', async () => false)).toBe(false)
  })
  it('never suppresses a real address because the database check failed', async () => {
    expect(await shouldSuppress('member@company.com', async () => { throw new Error('function missing') })).toBe(false)
  })
})

describe('suppressedLogRow', () => {
  it('keeps the full body so a test can read the link, and marks it not sent', () => {
    const row = suppressedLogRow({ to: 'e2e.invitee@company.example', subject: 'Invitation', html: '<a href="https://x.example/accept?t=1">Accept</a>' })
    expect(row.delivery_status).toBe('suppressed')
    expect(row.body_html).toContain('accept?t=1')
    expect(row.body_text).toBe('Accept')
    expect(row.sent_at).toBeNull()
  })
})
