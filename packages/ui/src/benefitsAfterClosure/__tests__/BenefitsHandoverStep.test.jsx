/**
 * v1368 — the benefits handover step on closure: hidden while the module is off, shows the derived transition
 * status, needs an owner before handing over, saves rows, and offers "Advance one period" in the Simulator only.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

vi.mock('@nidus/supabase', () => ({ platformDb: {}, simDb: {} }))
const access = { available: true, loading: false }
vi.mock('@nidus/shared/hooks/useModuleAccess', () => ({ useModuleAccess: () => access, default: () => access }))
const { CONFIG } = vi.hoisted(() => ({ CONFIG: { app: 'platform', db: {} } }))
vi.mock('@nidus/shared/context/AppConfigContext.jsx', async () => ({ useAppConfig: () => CONFIG, default: (await import('react')).createContext(CONFIG) }))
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
vi.mock('../../RegionalDateInput', () => ({
  default: ({ id, value, onChange }) => <input id={id} aria-label={id} value={value} onChange={(e) => onChange(e.target.value)} />,
}))
vi.mock('../../SelectField', () => ({
  default: ({ id, value, onChange, options }) => (
    <select id={id} aria-label={id} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Choose</option>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  ),
}))

const state = { data: null }
const saveHandover = vi.fn()
const advancePeriod = vi.fn(async () => ({ advanced: 1 }))
vi.mock('@nidus/shared/services/benefitsAfterClosureService', async (orig) => {
  const real = await orig()
  return {
    ...real,
    getHandover: vi.fn(async () => state.data),
    saveHandover: (...args) => saveHandover(...args),
    advancePeriod: (...args) => advancePeriod(...args),
  }
})

import BenefitsHandoverStep from '../BenefitsHandoverStep.jsx'

const B1 = { benefit_id: 'b1', benefit_ref: 'BEN-0001', name: 'Faster invoice processing', benefit_status: 'in_progress', frequency: 'monthly', handed_over: false }
const B2 = { benefit_id: 'b2', benefit_ref: 'BEN-0002', name: 'Lower office running costs', benefit_status: 'planned', frequency: 'on_demand', handed_over: false }
const base = () => ({
  can_edit: true,
  today: '2027-01-10',
  default_review_by: '2028-01-10',
  transition_status: 'not_started',
  members: [{ id: 'u1', name: 'Head of Finance' }],
  benefits: [B1, B2],
})

describe('BenefitsHandoverStep', () => {
  beforeEach(() => {
    access.available = true
    CONFIG.app = 'platform'
    state.data = base()
    saveHandover.mockReset()
    advancePeriod.mockClear()
    showSuccess.mockClear()
  })

  it('renders nothing while the module is off', () => {
    access.available = false
    const { container } = render(<BenefitsHandoverStep projectRef="PRJ-1" />)
    expect(container).toBeEmptyDOMElement()
  })

  it('lists open benefits and reports the derived transition status', async () => {
    const onStatusChange = vi.fn()
    render(<BenefitsHandoverStep projectRef="PRJ-1" onStatusChange={onStatusChange} />)
    expect(await screen.findByText('Faster invoice processing')).toBeInTheDocument()
    expect(screen.getByText('Lower office running costs')).toBeInTheDocument()
    expect(onStatusChange).toHaveBeenCalledWith('not_started')
    expect(screen.getByText(/Transition:/)).toBeInTheDocument()
    expect(screen.getByLabelText('bac-b1-due')).toHaveValue('2027-02-10')
    expect(screen.getByText('Not needed')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Hand over all 2' })).toBeInTheDocument()
  })

  it('needs an owner before handing over', async () => {
    render(<BenefitsHandoverStep projectRef="PRJ-1" />)
    const buttons = await screen.findAllByRole('button', { name: /Hand over$/ })
    fireEvent.click(buttons[0])
    expect(await screen.findByText('Choose an owner.')).toBeInTheDocument()
    expect(saveHandover).not.toHaveBeenCalled()
  })

  it('saves one row and shows the new status', async () => {
    saveHandover.mockResolvedValue({ ...base(), transition_status: 'in_progress', benefits: [{ ...B1, handed_over: true, owner_id: 'u1' }, B2] })
    const onStatusChange = vi.fn()
    render(<BenefitsHandoverStep projectRef="PRJ-1" onStatusChange={onStatusChange} />)
    fireEvent.change(await screen.findByLabelText('bac-b1-owner'), { target: { value: 'u1' } })
    fireEvent.click(screen.getAllByRole('button', { name: /Hand over$/ })[0])
    await waitFor(() => expect(saveHandover).toHaveBeenCalled())
    expect(saveHandover.mock.calls[0][1]).toBe('PRJ-1')
    expect(saveHandover.mock.calls[0][2]).toEqual([{ benefit_id: 'b1', owner_id: 'u1', next_due_date: '2027-02-10', review_by_date: '2028-01-10' }])
    await waitFor(() => expect(onStatusChange).toHaveBeenLastCalledWith('in_progress'))
    expect(showSuccess).toHaveBeenCalledWith(expect.objectContaining({ recordId: 'BEN-0001', operation: 'updated' }))
    expect(await screen.findByText('Handed over')).toBeInTheDocument()
  })

  it('read-only readers cannot hand over', async () => {
    state.data = { ...base(), can_edit: false }
    render(<BenefitsHandoverStep projectRef="PRJ-1" />)
    expect(await screen.findByText(/Only the project manager or a PMO admin/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Hand over/ })).toBeNull()
  })

  it('offers Advance one period in the Simulator once something is handed over', async () => {
    CONFIG.app = 'simulator'
    state.data = { ...base(), benefits: [{ ...B1, handed_over: true, owner_id: 'u1', next_due_date: '2027-02-10', review_by_date: '2028-01-10' }] }
    render(<BenefitsHandoverStep projectRef="SIM-1" />)
    fireEvent.click(await screen.findByRole('button', { name: /Advance one period/ }))
    await waitFor(() => expect(advancePeriod).toHaveBeenCalledWith(CONFIG.db, 'SIM-1'))
  })

  it('does not offer Advance one period on the Platform', async () => {
    state.data = { ...base(), benefits: [{ ...B1, handed_over: true, owner_id: 'u1', next_due_date: '2027-02-10', review_by_date: '2028-01-10' }] }
    render(<BenefitsHandoverStep projectRef="PRJ-1" />)
    await screen.findByText('Faster invoice processing')
    expect(screen.queryByRole('button', { name: /Advance one period/ })).toBeNull()
  })
})
