/** v1371 — portal-file core. */
import { describe, expect, it, vi } from 'vitest'
import { handlePortalFile, readRequest, LINK_SECONDS } from '../portalFile.js'

const VISIT = 'a'.repeat(64)
const ID = '0f0e0d0c-0b0a-4909-8807-060504030201'
const LOC = { ok: true, bucket: 'portal-evidence', path: 'platform/p/i/site.jpg', file_name: 'site.jpg', mime_type: 'image/jpeg' }

describe('readRequest', () => {
  it('accepts a full request and refuses bad ones', () => {
    expect(readRequest({ visit: VISIT, kind: 'evidence', id: ID })).toEqual({ visit: VISIT, kind: 'evidence', id: ID, download: false })
    expect(readRequest({ visit: 'short', kind: 'evidence', id: ID })).toBeNull()
    expect(readRequest({ visit: VISIT, kind: 'other', id: ID })).toBeNull()
    expect(readRequest({ visit: VISIT, kind: 'report', id: 'x' })).toBeNull()
    expect(readRequest(null)).toBeNull()
  })
})

describe('handlePortalFile', () => {
  it('returns a 5-minute link for a shared file', async () => {
    const rpc = vi.fn(async () => ({ data: LOC, error: null }))
    const sign = vi.fn(async () => ({ url: 'https://files.example/signed' }))
    const out = await handlePortalFile({ visit: VISIT, kind: 'evidence', id: ID, download: true }, rpc, sign)
    expect(out.status).toBe(200)
    expect(out.body.url).toBe('https://files.example/signed')
    expect(rpc).toHaveBeenCalledWith('portal_guest_file_location', { p_visit: VISIT, p_kind: 'evidence', p_id: ID })
    expect(sign).toHaveBeenCalledWith('portal-evidence', 'platform/p/i/site.jpg', LINK_SECONDS, 'site.jpg')
  })

  it('says the visit ended, or the file is not shared', async () => {
    const ended = await handlePortalFile({ visit: VISIT, kind: 'evidence', id: ID }, async () => ({ data: { ok: false, reason: 'visit_ended' } }), vi.fn())
    expect(ended.status).toBe(401)
    const gone = await handlePortalFile({ visit: VISIT, kind: 'report', id: ID }, async () => ({ data: { ok: false, reason: 'not_found' } }), vi.fn())
    expect(gone.status).toBe(404)
  })

  it('refuses a bad request, an unknown bucket and server errors', async () => {
    expect((await handlePortalFile({}, vi.fn(), vi.fn())).status).toBe(400)
    const odd = await handlePortalFile({ visit: VISIT, kind: 'evidence', id: ID }, async () => ({ data: { ...LOC, bucket: 'avatars' } }), vi.fn())
    expect(odd.status).toBe(404)
    expect((await handlePortalFile({ visit: VISIT, kind: 'evidence', id: ID }, async () => ({ error: { message: 'x' } }), vi.fn())).status).toBe(500)
    expect((await handlePortalFile({ visit: VISIT, kind: 'evidence', id: ID }, async () => ({ data: LOC }), async () => ({}))).status).toBe(500)
  })
})
