/** v1371 — client portal services: messages, file helpers, grouping and the guest page's device memory. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  evidenceFolder, groupByMilestone, inviteGuest, reasonText, reportFolder, safeFileName, saveEvidence,
  signoffLabel, unwrap, uploadPortalFile, MAX_FILE_BYTES,
} from '../portalService.js'
import {
  cleanCode, decide, fileLink, forgetVisit, rememberLink, rememberVisit, savedLink, savedVisit,
} from '../guestPortalService.js'

const dbReturning = (data, error = null) => ({ rpc: vi.fn(async () => ({ data, error })) })

describe('reasons', () => {
  it('turns { ok: false } into a plain error and passes answers through', () => {
    expect(unwrap({ ok: true, id: 'x' })).toEqual({ ok: true, id: 'x' })
    expect(() => unwrap({ ok: false, reason: 'no_evidence' })).toThrow(/Publish evidence/)
    expect(reasonText('guest_limit', { max_guests: 25 })).toMatch(/25 active guests/)
    expect(reasonText('expiry_out_of_range', { max_days: 365 })).toMatch(/365 days/)
    expect(reasonText('something_new')).toMatch(/went wrong/)
  })

  it('raises the reason from team calls', async () => {
    const db = dbReturning({ ok: false, reason: 'already_invited' })
    await expect(inviteGuest(db, 'p1', { email: 'client.director@company.example' })).rejects.toThrow(/already has an active invitation/)
    expect(db.rpc).toHaveBeenCalledWith('portal_invite_guest', expect.objectContaining({ p_portal: 'p1', p_email: 'client.director@company.example', p_expires_on: null }))
  })

  it('sends file lists and leaves an empty removal list out', async () => {
    const db = dbReturning({ ok: true, id: 'i1' })
    await saveEvidence(db, 'p1', { id: 'i1', title: 'Handover photos', addFiles: [{ source: 'upload' }] })
    expect(db.rpc.mock.calls[0][1]).toMatchObject({ p_item: 'i1', p_milestone: null, p_add_files: [{ source: 'upload' }], p_remove_files: null })
  })
})

describe('files', () => {
  it('builds folders per app and safe names', () => {
    expect(evidenceFolder('platform', 'pr', 'it')).toBe('platform/pr/it/')
    expect(evidenceFolder('simulator', 'pr', 'it')).toBe('simulator/pr/it/')
    expect(reportFolder('platform', 'pr')).toBe('platform/pr/reports/')
    expect(safeFileName('Site photo (Block A).JPG')).toBe('Site-photo-Block-A.JPG')
    expect(safeFileName('')).toBe('file')
  })

  it('uploads under the folder and refuses large files', async () => {
    const upload = vi.fn(async () => ({ error: null }))
    const db = { storage: { from: vi.fn(() => ({ upload })) } }
    const entry = await uploadPortalFile(db, 'platform/pr/it/', { name: 'cert.pdf', size: 10, type: 'application/pdf' })
    expect(entry).toMatchObject({ source: 'upload', bucket: 'portal-evidence', name: 'cert.pdf', size: 10 })
    expect(entry.path.startsWith('platform/pr/it/')).toBe(true)
    await expect(uploadPortalFile(db, 'x/', { name: 'big.mov', size: MAX_FILE_BYTES + 1 })).rejects.toThrow(/25 MB/)
  })
})

describe('sign-off labels and grouping', () => {
  it('uses the audience wording', () => {
    expect(signoffLabel({ status: 'accepted' }, { accepted: 'Donor accepted' })).toBe('Donor accepted')
    expect(signoffLabel({ status: 'rejected', label: 'Client rejected' })).toBe('Client rejected')
    expect(signoffLabel({ status: 'waiting' }, { party: 'Donor' })).toBe('Waiting for donor')
    expect(signoffLabel(null)).toBe('')
  })

  it('groups evidence by milestone order with unlinked items last', () => {
    const ms = [{ id: 'm1', name: 'Design' }, { id: 'm2', name: 'Build' }]
    const groups = groupByMilestone([{ id: 'a', milestone_id: 'm2' }, { id: 'b', milestone_id: null }, { id: 'c', milestone_id: 'm1' }], ms)
    expect(groups.map((g) => g.milestone?.id || '')).toEqual(['m1', 'm2', ''])
  })
})

describe('guest page', () => {
  beforeEach(() => { localStorage.clear(); sessionStorage.clear() })

  it('remembers the personal link on the device and the visit in the tab', () => {
    rememberLink('Example-Roads', 'tok')
    expect(savedLink('example-roads')).toBe('tok')
    rememberVisit('example-roads', 'visit')
    expect(savedVisit('EXAMPLE-ROADS')).toBe('visit')
    forgetVisit('example-roads')
    expect(savedVisit('example-roads')).toBe('')
  })

  it('cleans typed codes', () => {
    expect(cleanCode(' 481 516 ')).toBe('481516')
    expect(cleanCode('12345678')).toBe('123456')
  })

  it('raises a decision refusal and returns file links', async () => {
    await expect(decide(dbReturning({ ok: false, reason: 'comment_required' }), 'v', 's', 'accept', '')).rejects.toThrow(/comment is required/)
    const db = { functions: { invoke: vi.fn(async () => ({ data: { url: 'https://files.example/x' }, error: null })) } }
    expect(await fileLink(db, 'v', 'evidence', 'f1')).toBe('https://files.example/x')
    expect(db.functions.invoke).toHaveBeenCalledWith('portal-file', { body: { visit: 'v', kind: 'evidence', id: 'f1', download: false } })
    const bad = { functions: { invoke: vi.fn(async () => ({ data: null, error: { context: { json: async () => ({ error: 'Your visit has ended.' }) } } })) } }
    await expect(fileLink(bad, 'v', 'evidence', 'f1')).rejects.toThrow(/visit has ended/)
  })
})
