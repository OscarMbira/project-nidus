/**
 * v1369 — offline field capture pages: the badge, the offline record form (queues a create), the clash page
 * (choose per field, then resolve), the sign-out guard (Discard / Cancel) and the PMO page in the Simulator.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

vi.mock('@nidus/supabase', () => ({ platformDb: {}, simDb: {} }))
const { CONFIG, FC } = vi.hoisted(() => ({ CONFIG: { app: 'platform', db: {} }, FC: { current: null } }))
vi.mock('@nidus/shared/context/AppConfigContext.jsx', async () => ({ useAppConfig: () => CONFIG, default: (await import('react')).createContext(CONFIG) }))
vi.mock('@nidus/shared/fieldCapture/FieldCaptureContext.jsx', () => ({ useFieldCapture: () => FC.current }))
vi.mock('@nidus/shared/context/FieldHelpContext', () => ({
  FieldHelpScope: ({ children }) => children,
  useFieldHelpEntry: () => null,
  useFieldHelpScope: () => null,
}))
vi.mock('@nidus/shared/context/UnsavedChangesContext', () => ({
  useUnsavedChangesGuard: () => ({ confirmDiscard: (fn) => fn?.(), requestNavigation: vi.fn(), confirmBack: vi.fn() }),
}))
const showSuccess = vi.fn()
vi.mock('@nidus/shared/hooks/useSuccessModal', () => ({ useSuccessModal: () => ({ showSuccess, modal: null }) }))
vi.mock('../../RegisterFieldInput.jsx', () => ({
  default: ({ field, value, onChange }) => <input aria-label={field.field_label} value={value ?? ''} onChange={(e) => onChange(e.target.value)} />,
}))
const devices = vi.fn(async () => [{ name: 'Learner', app: 'simulator', device_label: 'Phone', waiting: 2, attention: 0 }])
vi.mock('@nidus/shared/fieldCapture/fieldCaptureService.js', async (orig) => ({
  ...(await orig()),
  getDeviceList: (...a) => devices(...a),
  getSettings: vi.fn(async () => null),
  getRegisterSettings: vi.fn(async () => []),
}))

import FieldCaptureStatusBadge from '../FieldCaptureStatusBadge.jsx'
import OfflineRecordPage from '../OfflineRecordPage.jsx'
import ClashPage from '../ClashPage.jsx'
import FieldCapturePmoPage from '../FieldCapturePmoPage.jsx'
import { confirmSignOut } from '@nidus/shared/fieldCapture/signOutGuard.js'

const PROJECT = { id: '11111111-1111-4111-8111-111111111111', name: 'Example Roads', code: 'PRJ-0001' }
const REGISTER = {
  id: 'reg-1', register_key: 'con_site_diary', label: 'Site diary', record_location: false,
  status_workflow: [{ key: 'open', label: 'Open' }, { key: 'closed', label: 'Closed' }],
  fields: [{ field_key: 'weather', field_label: 'Weather', field_type: 'text', display_order: 1 }],
}

function makeFc(over = {}) {
  return {
    ready: true, moduleOn: true, online: true, offlineMode: false, practiseOffline: false, app: 'platform',
    summary: { waiting: 0, attention: 0, sent: 0, photosWaiting: 0, unsynced: 0 },
    items: [], packs: [{ project: PROJECT, registers: [REGISTER], records: [], tasks: [], task_statuses: [] }],
    settings: { photos_per_field: 10 }, level: 'ok', deviceLabel: 'Test phone',
    queueChange: vi.fn(async (item) => item), resolveClash: vi.fn(async () => null), discardPhotos: vi.fn(), syncNow: vi.fn(async () => null),
    getPack: (id) => (id === PROJECT.id ? { project: PROJECT, registers: [REGISTER], task_statuses: [] } : null),
    ...over,
  }
}

beforeEach(() => {
  showSuccess.mockClear()
  CONFIG.app = 'platform'
  FC.current = makeFc()
})

describe('FieldCaptureStatusBadge', () => {
  it('is hidden while nothing is waiting and the device is online', () => {
    render(<MemoryRouter><FieldCaptureStatusBadge /></MemoryRouter>)
    expect(screen.queryByTestId('field-capture-badge')).toBeNull()
  })

  it('shows the waiting count and links to Offline & sync', () => {
    FC.current = makeFc({ summary: { waiting: 3, attention: 0, unsynced: 3 } })
    render(<MemoryRouter><FieldCaptureStatusBadge /></MemoryRouter>)
    const badge = screen.getByTestId('field-capture-badge')
    expect(badge.textContent).toContain('Waiting to sync: 3')
    expect(badge.getAttribute('href')).toBe('/platform/offline-sync')
  })

  it('says how many need attention first', () => {
    FC.current = makeFc({ summary: { waiting: 1, attention: 2, unsynced: 3 } })
    render(<MemoryRouter><FieldCaptureStatusBadge /></MemoryRouter>)
    expect(screen.getByTestId('field-capture-badge').textContent).toContain('2 need attention')
  })
})

describe('sign-out guard', () => {
  it('signs out at once when nothing is waiting', async () => {
    render(<MemoryRouter><FieldCaptureStatusBadge /></MemoryRouter>)
    await expect(confirmSignOut()).resolves.toBe(true)
  })

  it('asks first when changes are waiting; Cancel keeps the person signed in, Discard signs out', async () => {
    FC.current = makeFc({ summary: { waiting: 2, attention: 0, unsynced: 2 } })
    render(<MemoryRouter><FieldCaptureStatusBadge /></MemoryRouter>)
    let answer
    act(() => { confirmSignOut().then((v) => { answer = v }) })
    expect(await screen.findByText('Changes not synced')).toBeTruthy()
    fireEvent.click(screen.getByText('Cancel'))
    await waitFor(() => expect(answer).toBe(false))

    act(() => { confirmSignOut().then((v) => { answer = v }) })
    fireEvent.click(await screen.findByTestId('fc-signout-discard'))
    await waitFor(() => expect(answer).toBe(true))
  })
})

describe('OfflineRecordPage', () => {
  const renderNew = () => render(
    <MemoryRouter initialEntries={[`/platform/offline-sync/record/new?project=${PROJECT.code}&register=reg-1`]}>
      <Routes><Route path="/platform/offline-sync/record/new" element={<OfflineRecordPage />} /></Routes>
    </MemoryRouter>,
  )

  it('needs a title before it queues the record', async () => {
    renderNew()
    fireEvent.click(screen.getByTestId('fc-save-record'))
    expect(await screen.findByText('Title is required.')).toBeTruthy()
    expect(FC.current.queueChange).not.toHaveBeenCalled()
  })

  it('queues a new record with the values typed, saved on the device', async () => {
    renderNew()
    fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Morning pour' } })
    fireEvent.change(screen.getByLabelText('Weather'), { target: { value: 'Dry' } })
    fireEvent.click(screen.getByTestId('fc-save-record'))
    await waitFor(() => expect(FC.current.queueChange).toHaveBeenCalled())
    const [item] = FC.current.queueChange.mock.calls[0]
    expect(item.kind).toBe('register_create')
    expect(item.project_id).toBe(PROJECT.id)
    expect(item.register_id).toBe('reg-1')
    expect(item.values).toMatchObject({ title: 'Morning pour', status: 'open', field_values: { weather: 'Dry' } })
    expect(showSuccess).toHaveBeenCalledWith(expect.objectContaining({ operation: 'created' }))
  })

  it('says when the record is not on this device', () => {
    FC.current = makeFc({ packs: [] })
    renderNew()
    expect(screen.getByText('This record is not in the offline copy on this device.')).toBeTruthy()
  })
})

describe('ClashPage', () => {
  const clashItem = {
    client_id: 'c-1', kind: 'register_edit', record_id: 'r-1', register_id: 'reg-1', project_id: PROJECT.id,
    display_id: 'SD-0004', state: 'attention', reason: 'clash',
    clashes: [{ field: 'field_values.weather', mine: 'Rain', server: 'Dry' }],
  }

  it('lets the person keep one value per field, then resolves the clash', async () => {
    FC.current = makeFc({ items: [clashItem] })
    render(
      <MemoryRouter initialEntries={['/platform/offline-sync/clash/c-1']}>
        <Routes><Route path="/platform/offline-sync/clash/:clientId" element={<ClashPage />} /></Routes>
      </MemoryRouter>,
    )
    expect(screen.getByText('Weather')).toBeTruthy()
    const save = screen.getByTestId('fc-resolve-clash')
    expect(save.disabled).toBe(true)
    fireEvent.click(screen.getByText(/Keep theirs/))
    expect(save.disabled).toBe(false)
    fireEvent.click(save)
    await waitFor(() => expect(FC.current.resolveClash).toHaveBeenCalledWith('c-1', { 'field_values.weather': 'theirs' }))
    expect(showSuccess).toHaveBeenCalled()
  })
})

describe('FieldCapturePmoPage', () => {
  it('shows only Offline devices in the Simulator', async () => {
    CONFIG.app = 'simulator'
    FC.current = makeFc({ app: 'simulator' })
    render(<MemoryRouter><FieldCapturePmoPage /></MemoryRouter>)
    expect(screen.queryByText('Settings')).toBeNull()
    expect(await screen.findByText('Learner')).toBeTruthy()
  })
})
