/**
 * v1370 — approvals on the move pages: Phone approvals list, the item page (justification required, not-for-you
 * shows nothing, decide), Approval alerts (consent before WhatsApp / SMS, practice code on screen), the PMO page
 * (notice before switching on, allowance gauge), quick update and the Simulator phone preview.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

vi.mock('@nidus/supabase', () => ({ platformDb: {}, simDb: {} }))
const { CONFIG, ACCESS, API, CONFIRM } = vi.hoisted(() => ({
  CONFIG: { app: 'platform', db: {} },
  ACCESS: { available: true, loading: false },
  API: {},
  CONFIRM: { answer: true, last: null },
}))
vi.mock('@nidus/shared/context/AppConfigContext.jsx', async () => ({ useAppConfig: () => CONFIG, default: (await import('react')).createContext(CONFIG) }))
vi.mock('@nidus/shared/hooks/useModuleAccess.js', () => ({ useModuleAccess: () => ACCESS }))
vi.mock('@nidus/shared/hooks/useCurrentProject', () => ({ useCurrentProject: () => ({ currentProjectId: null }) }))
vi.mock('@nidus/shared/hooks/usePlatformProjectId.js', () => ({ usePlatformProjectId: () => ({ projectId: null }) }))
vi.mock('@nidus/shared/context/FieldHelpContext', () => ({
  FieldHelpScope: ({ children }) => children,
  useFieldHelpEntry: () => null,
  useFieldHelpScope: () => null,
}))
vi.mock('@nidus/shared/context/UnsavedChangesContext', () => ({ useUnsavedChangesGuard: () => ({}) }))
const showSuccess = vi.fn()
vi.mock('@nidus/shared/hooks/useSuccessModal', () => ({ useSuccessModal: () => ({ showSuccess, modal: null }) }))
vi.mock('../../ConfirmDialog.jsx', () => ({
  useConfirmDialog: () => ({ confirm: async (o) => { CONFIRM.last = o; return CONFIRM.answer }, dialog: null }),
}))
vi.mock('@nidus/shared/mobileApprovals/mobileApprovalsService.js', () => Object.fromEntries([
  'getInbox', 'getItem', 'decide', 'getContact', 'setContact', 'startNumber', 'confirmNumber', 'removeNumber',
  'getSettings', 'setSettings', 'getMyProjects', 'createStatusUpdate', 'listStatusUpdates', 'deleteStatusUpdate',
  'createQuickDraft', 'getPreview', 'markPreviewRead', 'getLatestStatusUpdate',
].map((name) => [name, (...a) => API[name](...a)])))

import PhoneApprovalsPage from '../PhoneApprovalsPage.jsx'
import ApprovalItemPage, { NOT_FOR_YOU_TEXT } from '../ApprovalItemPage.jsx'
import ApprovalAlertsPage, { CONSENT_TEXT } from '../ApprovalAlertsPage.jsx'
import ApprovalsOnTheMovePmoPage, { allowanceView } from '../ApprovalsOnTheMovePmoPage.jsx'
import QuickUpdatePage from '../QuickUpdatePage.jsx'
import PhonePreviewPage, { previewBody } from '../PhonePreviewPage.jsx'
import { pickProject } from '../ProjectPicker.jsx'

const ITEM = {
  status: 'waiting', item_type: 'change_request', type_label: 'Change request', item_ref: 'CR-0007', item_id: 'i1',
  record_id: 'r1', title: 'Move go-live by two weeks', project_code: 'PRJ-01', project_name: 'Example Roads',
  requester_name: 'Project Manager', requested_at: '2026-12-20T09:00:00Z', days_waiting: 3,
  facts: [{ label: 'Impact', value: 'Two weeks later' }],
}

function at(path, element, route) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes><Route path={route || path.split('?')[0]} element={element} /></Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  showSuccess.mockClear()
  CONFIG.app = 'platform'
  ACCESS.available = true
  CONFIRM.answer = true
  for (const k of Object.keys(API)) delete API[k]
})

describe('PhoneApprovalsPage', () => {
  it('lists what is waiting with a link to each item', async () => {
    API.getInbox = vi.fn(async () => ({ module_on: true, items: [ITEM] }))
    at('/platform/phone-approvals', <PhoneApprovalsPage />)
    expect(await screen.findByText('CR-0007')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Quick update' }).getAttribute('href')).toBe('/platform/phone-approvals/update')
  })

  it('says the module is off', () => {
    ACCESS.available = false
    at('/platform/phone-approvals', <PhoneApprovalsPage />)
    expect(screen.getByText(/not switched on/)).toBeTruthy()
  })
})

describe('ApprovalItemPage', () => {
  const route = '/platform/phone-approvals/:type/:ref'

  it('needs a justification before Approve or Reject (rule 53) and decides with it', async () => {
    API.getItem = vi.fn(async () => ITEM)
    API.decide = vi.fn(async () => ({ decision: 'approved', item_ref: 'CR-0007', type_label: 'Change request' }))
    at('/platform/phone-approvals/change_request/CR-0007', <ApprovalItemPage />, route)
    expect(await screen.findByText('Move go-live by two weeks')).toBeTruthy()
    expect(screen.getByText('Two weeks later')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Open full record' }).getAttribute('href')).toBe('/platform/change-requests/r1')
    const approve = screen.getByRole('button', { name: 'Approve' })
    expect(approve.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText(/Justification/), { target: { value: '   ' } })
    expect(approve.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText(/Justification/), { target: { value: 'Within tolerance' } })
    expect(approve.disabled).toBe(false)
    fireEvent.click(approve)
    await waitFor(() => expect(API.decide).toHaveBeenCalledWith(CONFIG.db, 'change_request', 'CR-0007', 'approve', 'Within tolerance'))
    expect(showSuccess).toHaveBeenCalledWith(expect.objectContaining({ recordId: 'CR-0007', operation: 'updated' }))
  })

  it('does nothing when the confirmation is cancelled', async () => {
    CONFIRM.answer = false
    API.getItem = vi.fn(async () => ITEM)
    API.decide = vi.fn()
    at('/platform/phone-approvals/change_request/CR-0007', <ApprovalItemPage />, route)
    fireEvent.change(await screen.findByLabelText(/Justification/), { target: { value: 'No' } })
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }))
    await waitFor(() => expect(CONFIRM.last?.confirmLabel).toBe('Reject'))
    expect(API.decide).not.toHaveBeenCalled()
  })

  it('shows nothing of the record to someone who is not the approver (M12)', async () => {
    API.getItem = vi.fn(async () => ({ status: 'not_for_you', type_label: 'Change request' }))
    at('/platform/phone-approvals/change_request/CR-0007', <ApprovalItemPage />, route)
    expect(await screen.findByText(NOT_FOR_YOU_TEXT)).toBeTruthy()
    expect(screen.queryByLabelText(/Justification/)).toBeNull()
    expect(screen.queryByText('Move go-live by two weeks')).toBeNull()
  })

  it('says when the item is no longer waiting', async () => {
    API.getItem = vi.fn(async () => ({ status: 'not_waiting', type_label: 'Timesheet' }))
    at('/platform/phone-approvals/timesheet/t1', <ApprovalItemPage />, route)
    expect(await screen.findByText(/no longer waiting/)).toBeTruthy()
  })
})

const CONTACT = {
  module_on: true, practice: false, messaging_enabled: true, push_on: true, email_on: true, whatsapp_on: false, sms_on: false,
  phone: '+44 •••• 0123', phone_verified: true, whatsapp_consent: false, sms_consent: false, updated_at: null,
}

describe('ApprovalAlertsPage', () => {
  it('asks for consent before switching WhatsApp on (M5)', async () => {
    API.getContact = vi.fn(async () => CONTACT)
    API.setContact = vi.fn(async (_db, c) => ({ ...CONTACT, ...c, whatsapp_consent: true }))
    at('/platform/approval-alerts', <ApprovalAlertsPage />)
    fireEvent.click(await screen.findByLabelText('WhatsApp'))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText(/Tick the consent box/)).toBeTruthy()
    expect(API.setContact).not.toHaveBeenCalled()
    fireEvent.click(screen.getByLabelText(CONSENT_TEXT))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(API.setContact).toHaveBeenCalledWith(CONFIG.db, expect.objectContaining({ whatsapp_on: true, consent: true })))
  })

  it('keeps WhatsApp and SMS off until the number is confirmed', async () => {
    API.getContact = vi.fn(async () => ({ ...CONTACT, phone: null, phone_verified: false }))
    at('/platform/approval-alerts', <ApprovalAlertsPage />)
    expect((await screen.findByLabelText('WhatsApp')).disabled).toBe(true)
    expect(screen.getByLabelText('SMS').disabled).toBe(true)
  })

  it('shows the practice code on screen in the Simulator (M13)', async () => {
    CONFIG.app = 'simulator'
    API.getContact = vi.fn(async () => ({ ...CONTACT, practice: true, phone: null, phone_verified: false }))
    API.startNumber = vi.fn(async () => ({ sent: true, practice: true, code: '481516', channel: 'sms' }))
    at('/simulator/approval-alerts', <ApprovalAlertsPage />)
    fireEvent.change(await screen.findByPlaceholderText('+44 20 7946 0123'), { target: { value: '+44 20 7946 0123' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send code' }))
    expect(await screen.findByText('481516')).toBeTruthy()
    expect(API.startNumber).toHaveBeenCalledWith(CONFIG.db, '+44 20 7946 0123', 'sms')
  })
})

describe('ApprovalsOnTheMovePmoPage', () => {
  const SETTINGS = {
    module_on: true, can_edit: true, effective: { messaging_enabled: false, reminder_working_days: 2 }, organisation: null,
    allowance: { monthly: 100, topups: 0, used: 85, left: 15 },
  }

  it('shows the allowance and needs the notice to switch WhatsApp / SMS on', async () => {
    API.getSettings = vi.fn(async () => SETTINGS)
    API.setSettings = vi.fn(async () => SETTINGS)
    at('/pmo/oversight/approvals-on-the-move', <ApprovalsOnTheMovePmoPage />)
    expect(await screen.findByText(/85 of 100 messages used \(85%\)/)).toBeTruthy()
    fireEvent.click(screen.getByLabelText('WhatsApp and SMS for approvals'))
    CONFIRM.answer = false
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(CONFIRM.last?.title).toMatch(/Switch on WhatsApp/))
    expect(API.setSettings).not.toHaveBeenCalled()
    CONFIRM.answer = true
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(API.setSettings).toHaveBeenCalledWith(CONFIG.db, { messaging_enabled: true, reminder_working_days: 2, notice_accepted: true }))
  })

  it('works out the gauge', () => {
    expect(allowanceView({ monthly: 100, topups: 50, used: 150, left: 0 })).toEqual({ total: 150, used: 150, left: 0, pct: 100, tone: 'red' })
    expect(allowanceView({ monthly: 0, topups: 0, used: 0, left: 0 }).pct).toBe(0)
  })
})

describe('QuickUpdatePage', () => {
  it('saves a status update on the chosen project', async () => {
    API.getMyProjects = vi.fn(async () => [{ id: 'p1', code: 'PRJ-01', name: 'Example Roads' }])
    API.createStatusUpdate = vi.fn(async () => ({ id: 's1', status_reference: 'PSU-0001', rag: 'amber' }))
    at('/platform/phone-approvals/update?projectId=PRJ-01', <QuickUpdatePage />, '/platform/phone-approvals/update')
    fireEvent.click(await screen.findByLabelText('Amber — at risk'))
    fireEvent.change(screen.getByLabelText(/Note/), { target: { value: 'Supplier late on steel' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save status update' }))
    await waitFor(() => expect(API.createStatusUpdate).toHaveBeenCalledWith(CONFIG.db, 'p1', 'amber', 'Supplier late on steel'))
    expect(showSuccess).toHaveBeenCalledWith(expect.objectContaining({ recordId: 'PSU-0001', operation: 'created' }))
  })

  it('resolves ?projectId= only within my own projects', () => {
    const list = [{ id: 'p1', code: 'PRJ-01' }, { id: 'p2', code: 'PRJ-02' }]
    expect(pickProject(list, 'prj-02')).toEqual(list[1])
    expect(pickProject(list, 'p1')).toEqual(list[0])
    expect(pickProject(list, 'OTHER-ORG')).toBeNull()
    expect(pickProject([list[0]], null)).toEqual(list[0])
  })
})

describe('PhonePreviewPage', () => {
  it('lists the practice messages and fills the link', async () => {
    CONFIG.app = 'simulator'
    API.getPreview = vi.fn(async () => ({ module_on: true, rows: [{ id: 'x1', channel: 'whatsapp', kind: 'waiting', title: 'Approval needed', body: 'Open: /simulator/phone-approvals/timesheet/t1', link: '/simulator/phone-approvals/timesheet/t1', read: false, created_at: '2026-12-30T10:00:00Z', project_code: 'PRA-01' }] }))
    at('/simulator/phone-preview', <PhonePreviewPage />)
    expect(await screen.findByText('Approval needed')).toBeTruthy()
    expect(previewBody({ body: 'Go {link}', link: '/a' })).toBe('Go /a')
  })
})
