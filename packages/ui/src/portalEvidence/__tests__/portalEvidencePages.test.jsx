/**
 * v1371 — client and donor portal pages: the portal workspace (module off, evidence list, sending for sign-off on the
 * Platform and to the Simulator's practice client), the evidence page (title required, save), guests (limit and
 * staff warning), the guest page (personal link, code, decision needs a comment), settings and the milestone badge.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

vi.mock('@nidus/supabase', () => ({ platformDb: {}, simDb: {} }))
const { CONFIG, API, GUEST, CONFIRM } = vi.hoisted(() => ({
  CONFIG: { app: 'platform', db: {} },
  API: {},
  GUEST: {},
  CONFIRM: { answer: true, last: null },
}))
vi.mock('@nidus/shared/context/AppConfigContext.jsx', async () => ({ useAppConfig: () => CONFIG, default: (await import('react')).createContext(CONFIG) }))
vi.mock('@nidus/shared/hooks/useRegionalFormatSettings', () => ({ useRegionalFormatSettings: () => null }))
vi.mock('@nidus/shared/context/FieldHelpContext', () => ({
  FieldHelpScope: ({ children }) => children,
  useFieldHelpEntry: () => null,
  useFieldHelpScope: () => null,
}))
vi.mock('@nidus/shared/context/UnsavedChangesContext', () => ({ useUnsavedChangesGuard: () => ({ confirmDiscard: (go) => go() }) }))
const showSuccess = vi.fn()
vi.mock('@nidus/shared/hooks/useSuccessModal', () => ({ useSuccessModal: () => ({ showSuccess, modal: null }) }))
vi.mock('../../ConfirmDialog.jsx', () => ({
  useConfirmDialog: () => ({ confirm: async (o) => { CONFIRM.last = o; return CONFIRM.answer }, dialog: null }),
}))
vi.mock('../../ExportRecordMenu.jsx', () => ({ default: () => null }))
vi.mock('@nidus/shared/portalEvidence/portalService.js', async (importOriginal) => {
  const real = await importOriginal()
  const names = [
    'resolvePortal', 'listPortalSections', 'setSectionVisible', 'getTeamState', 'getGuestCandidates', 'inviteGuest', 'revokeGuest',
    'renewGuest', 'shareItem', 'unshareItem', 'getPickableFiles', 'getEvidence', 'saveEvidence', 'evidenceAction', 'sendForSignoff',
    'withdrawSignoff', 'getMilestoneSignoff', 'publishReport', 'unpublishReport', 'getActivity', 'getPortalSettings', 'setPortalSettings',
    'getPreview', 'uploadPortalFile', 'teamFileLink',
  ]
  return { ...real, ...Object.fromEntries(names.map((n) => [n, (...a) => API[n](...a)])) }
})
vi.mock('@nidus/shared/portalEvidence/guestPortalService.js', async (importOriginal) => {
  const real = await importOriginal()
  const names = ['getBranding', 'startSignIn', 'verifyCode', 'getView', 'signOut', 'decide', 'openReport', 'fileLink']
  return { ...real, ...Object.fromEntries(names.map((n) => [n, (...a) => GUEST[n](...a)])) }
})

import ClientPortalWorkspace from '../ClientPortalWorkspace.jsx'
import EvidenceItemPage from '../EvidenceItemPage.jsx'
import GuestsPage from '../GuestsPage.jsx'
import GuestPortalPage, { PortalView } from '../GuestPortalPage.jsx'
import PortalSettingsPage from '../PortalSettingsPage.jsx'
import MilestonePortalBadge from '../MilestonePortalBadge.jsx'

const PORTAL = { id: 'p1', portal_name: 'Example Freight portal', portal_slug: 'example-freight', project_id: 'proj1', is_active: true, audience: 'client' }
const WORDING = { party: 'Client', accepted: 'Client accepted', rejected: 'Client rejected', evidence: 'Evidence', reports: 'Reports', risks_issues: 'Risks & issues' }
const STATE = {
  ok: true, schema: 'public', project_id: 'proj1', can_manage: true, audience: 'client', wording: WORDING,
  section_catalogue: [{ key: 'overview', label: 'Overview', sort_order: 1 }, { key: 'evidence', label: 'Evidence', sort_order: 3 }],
  limits: { max_guests: 25, invite_days_default: 90, invite_days_max: 365 },
  milestones: [{ id: 'm1', name: 'Foundations complete', status: 'achieved', target_date: '2027-02-01' }],
  evidence: [{ id: 'e1', reference: 'PEV-0001', title: 'Site photos', status: 'published', milestone_id: 'm1', files: 2, created_by: 'Site Engineer' }],
  signoffs: [], shared: [], share_options: [], reports: [], highlight_reports: [],
  guests: [{ id: 'g1', name: 'Head of Finance', email: 'head.of.finance@company.example', status: 'active', expires_at: '2027-04-01T00:00:00Z' }],
}

function at(path, element, route) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes><Route path={route} element={element} /></Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  showSuccess.mockClear()
  CONFIG.app = 'platform'
  CONFIRM.answer = true
  CONFIRM.last = null
  for (const k of Object.keys(API)) delete API[k]
  for (const k of Object.keys(GUEST)) delete GUEST[k]
  API.resolvePortal = vi.fn(async () => PORTAL)
  API.listPortalSections = vi.fn(async () => [{ id: 's1', section_key: 'overview', is_visible: true }])
  API.getTeamState = vi.fn(async () => STATE)
  globalThis.localStorage?.clear?.()
  globalThis.sessionStorage?.clear?.()
})

describe('ClientPortalWorkspace', () => {
  it('shows only Details and Audit details when the module is off', async () => {
    API.getTeamState = vi.fn(async () => { throw Object.assign(new Error('off'), { reason: 'module_off' }) })
    at('/pm/settings/client-portal/example-freight', <ClientPortalWorkspace />, '/pm/settings/client-portal/:id')
    expect(await screen.findByText(/not switched on/)).toBeTruthy()
    expect(screen.queryByRole('tab', { name: 'Evidence' })).toBeNull()
    expect(screen.getByRole('tab', { name: 'Audit details' })).toBeTruthy()
    expect(API.resolvePortal).toHaveBeenCalledWith(CONFIG.db, 'example-freight')
  })

  it('lists evidence and sends an achieved milestone for sign-off', async () => {
    API.sendForSignoff = vi.fn(async () => ({ ok: true, id: 'so1', status: 'waiting', reference: 'PSO-0001' }))
    at('/pm/settings/client-portal/example-freight', <ClientPortalWorkspace />, '/pm/settings/client-portal/:id')
    fireEvent.click(await screen.findByRole('tab', { name: 'Evidence' }))
    expect(screen.getAllByText('Site photos').length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('tab', { name: 'Sign-off' }))
    fireEvent.click(screen.getAllByRole('button', { name: 'Send for sign-off' })[0])
    await waitFor(() => expect(API.sendForSignoff).toHaveBeenCalledWith(CONFIG.db, 'p1', 'm1'))
    expect(CONFIRM.last.message).toMatch(/emailed/)
    await waitFor(() => expect(showSuccess).toHaveBeenCalledWith(expect.objectContaining({ recordId: 'PSO-0001', operation: 'created' })))
  })

  it('tells the Simulator learner what the practice client decided', async () => {
    CONFIG.app = 'simulator'
    API.sendForSignoff = vi.fn(async () => ({ ok: true, status: 'rejected', decided_by: 'Practice Client', comment: 'No evidence was published.' }))
    at('/simulator/pm/settings/client-portal/example-freight', <ClientPortalWorkspace />, '/simulator/pm/settings/client-portal/:id')
    expect(await screen.findByRole('button', { name: /View as client/ })).toBeTruthy()
    expect(screen.queryByRole('tab', { name: 'Activity' })).toBeNull()
    fireEvent.click(screen.getByRole('tab', { name: 'Sign-off' }))
    fireEvent.click(screen.getAllByRole('button', { name: 'Send for sign-off' })[0])
    await waitFor(() => expect(showSuccess).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringMatching(/Practice Client rejected the milestone: No evidence/) })))
  })
})

describe('EvidenceItemPage', () => {
  it('needs a title, then saves a draft with the uploaded file under the item folder', async () => {
    API.uploadPortalFile = vi.fn(async (db, folder, file) => ({ source: 'upload', bucket: 'portal-evidence', path: `${folder}x-${file.name}`, name: file.name, size: file.size }))
    API.saveEvidence = vi.fn(async () => ({ ok: true, reference: 'PEV-0002' }))
    at('/pm/settings/client-portal/example-freight/evidence/new', <EvidenceItemPage mode="create" />, '/pm/settings/client-portal/:id/evidence/new')
    fireEvent.click(await screen.findByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Enter a title.')).toBeTruthy()
    fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Handover photos' } })
    const file = new File(['x'], 'photo.jpg', { type: 'image/jpeg' })
    fireEvent.change(document.getElementById('pe-ev-upload'), { target: { files: [file] } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(API.saveEvidence).toHaveBeenCalled())
    const [, portalId, args] = API.saveEvidence.mock.calls[0]
    expect(portalId).toBe('p1')
    expect(args.title).toBe('Handover photos')
    expect(API.uploadPortalFile.mock.calls[0][1]).toBe(`platform/proj1/${args.id}/`)
    expect(showSuccess).toHaveBeenCalledWith(expect.objectContaining({ recordId: 'PEV-0002', operation: 'created' }))
  })
})

describe('GuestsPage', () => {
  it('warns before inviting a member of the organisation', async () => {
    API.getGuestCandidates = vi.fn(async () => [{ source: 'stakeholder', id: 'st1', name: 'Project Sponsor', email: 'sponsor@company.example', is_staff: true }])
    API.inviteGuest = vi.fn(async () => ({ ok: true, expires_on: '2027-03-31', is_staff: true }))
    at('/pm/settings/client-portal/example-freight/guests', <GuestsPage />, '/pm/settings/client-portal/:id/guests')
    await screen.findByText(/Invite a guest/)
    fireEvent.change(screen.getByLabelText(/Email/), { target: { value: 'sponsor@company.example' } })
    // Typing does not pick the stakeholder, so no warning yet.
    expect(screen.queryByText(/member of your own organisation/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Send invitation/ }))
    await waitFor(() => expect(API.inviteGuest).toHaveBeenCalled())
    expect(showSuccess).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringMatching(/own organisation/) }))
  })

  it('stops invitations when the portal is full', async () => {
    API.getGuestCandidates = vi.fn(async () => [])
    API.getTeamState = vi.fn(async () => ({ ...STATE, limits: { ...STATE.limits, max_guests: 1 } }))
    at('/pm/settings/client-portal/example-freight/guests', <GuestsPage />, '/pm/settings/client-portal/:id/guests')
    expect(await screen.findByText(/already has 1 active guests/)).toBeTruthy()
    expect(screen.getByRole('button', { name: /Send invitation/ }).disabled).toBe(true)
  })
})

describe('GuestPortalPage', () => {
  it('asks for the personal link when the device has none', async () => {
    at('/portal/example-freight', <GuestPortalPage />, '/portal/:slug')
    expect(await screen.findByText(/link in your invitation email/)).toBeTruthy()
  })

  it('signs in with the link and an emailed code', async () => {
    GUEST.getBranding = vi.fn(async () => ({ ok: true, portal: { name: 'Example Freight portal' }, branding: { organisation_name: 'Example Freight Ltd' }, email_hint: 'h***@company.example' }))
    GUEST.startSignIn = vi.fn(async () => ({ ok: true, sent: true, email_hint: 'h***@company.example', minutes: 10 }))
    GUEST.verifyCode = vi.fn(async () => ({ ok: true, visit_token: 'v'.repeat(40) }))
    GUEST.getView = vi.fn(async () => ({ ok: true, portal: { name: 'Example Freight portal' }, wording: WORDING, sections: [{ key: 'milestones', label: 'Milestones' }], milestones: [], manager: { name: 'Project Manager', email: 'pm@company.example' } }))
    at(`/portal/example-freight?t=${'t'.repeat(40)}`, <GuestPortalPage />, '/portal/:slug')
    fireEvent.click(await screen.findByRole('button', { name: /Email me a code/ }))
    fireEvent.change(await screen.findByLabelText(/Code/), { target: { value: '123 456' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    await waitFor(() => expect(GUEST.verifyCode).toHaveBeenCalledWith(CONFIG.db, 'example-freight', 't'.repeat(40), '123456'))
    expect(await screen.findByText('Project Manager')).toBeTruthy()
  })

  it('needs a comment before a milestone can be accepted or rejected', () => {
    const onDecide = vi.fn()
    const view = {
      portal: { name: 'Example Freight portal' }, wording: WORDING, sections: [{ key: 'milestones', label: 'Milestones' }],
      milestones: [{ id: 'm1', name: 'Foundations complete', status: 'achieved', target_date: '2027-02-01', signoff: { id: 'so1', status: 'waiting', evidence: [] } }],
    }
    render(<MemoryRouter><PortalView view={view} onDecide={onDecide} onOpenFile={() => {}} /></MemoryRouter>)
    const accept = screen.getByRole('button', { name: 'Accept' })
    expect(accept.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText(/Comment/), { target: { value: 'Seen on site.' } })
    fireEvent.click(accept)
    expect(onDecide).toHaveBeenCalledWith(view.milestones[0], 'accept', 'Seen on site.')
  })

  it('opens on Milestones when a sign-off is waiting, otherwise on the first section', () => {
    const sections = [{ key: 'overview', label: 'Overview' }, { key: 'milestones', label: 'Milestones' }]
    const milestone = { id: 'm1', name: 'Foundations complete', status: 'achieved', target_date: '2027-02-01' }
    const base = { portal: { name: 'Example Freight portal' }, wording: WORDING, sections, overview: { milestones_total: 1, milestones_achieved: 1 } }
    const { unmount } = render(<MemoryRouter><PortalView view={{ ...base, milestones: [{ ...milestone, signoff: { id: 'so1', status: 'waiting', evidence: [] } }] }} onDecide={() => {}} onOpenFile={() => {}} /></MemoryRouter>)
    expect(screen.getByRole('button', { name: 'Milestones' }).getAttribute('aria-current')).toBe('page')
    unmount()
    render(<MemoryRouter><PortalView view={{ ...base, milestones: [milestone] }} onDecide={() => {}} onOpenFile={() => {}} /></MemoryRouter>)
    expect(screen.getByRole('button', { name: 'Overview' }).getAttribute('aria-current')).toBe('page')
  })
})

describe('PortalSettingsPage', () => {
  it('refuses a value above the system default', async () => {
    const sys = { invite_days_default: 90, invite_days_max: 365, code_minutes: 10, code_tries: 5, visit_hours: 8, max_guests: 25, reminder_working_days: 5 }
    API.getPortalSettings = vi.fn(async () => ({ ok: true, system: sys, organisation: null }))
    API.setPortalSettings = vi.fn()
    at('/pmo/admin/client-portals/settings', <PortalSettingsPage />, '/pmo/admin/client-portals/settings')
    fireEvent.change(await screen.findByLabelText(/Active guests per portal/), { target: { value: '40' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText(/from 1 to 25/)).toBeTruthy()
    expect(API.setPortalSettings).not.toHaveBeenCalled()
  })
})

describe('MilestonePortalBadge', () => {
  it('shows the client decision', async () => {
    API.getMilestoneSignoff = vi.fn(async () => ({ status: 'accepted', label: 'Client accepted', decided_name: 'Head of Finance', comment: 'Thank you.' }))
    render(<MilestonePortalBadge milestoneId="m1" />)
    expect(await screen.findByText('Client accepted')).toBeTruthy()
    expect(screen.getByText(/Head of Finance: Thank you/)).toBeTruthy()
  })
})
