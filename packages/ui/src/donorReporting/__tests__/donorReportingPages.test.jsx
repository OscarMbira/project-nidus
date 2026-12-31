/**
 * v1372 — donor reporting pages: the read-only report a donor sees on the portal, the report page (sign-off needs a
 * comment, only the allowed sign-off can be decided, module off), and the template page (sections can be added and
 * one of a kind is enforced before saving).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

vi.mock('@nidus/supabase', () => ({ platformDb: {}, simDb: {} }))
const { CONFIG, API } = vi.hoisted(() => ({ CONFIG: { app: 'platform', db: {} }, API: {} }))
vi.mock('@nidus/shared/context/AppConfigContext.jsx', async () => ({ useAppConfig: () => CONFIG, default: (await import('react')).createContext(CONFIG) }))
vi.mock('@nidus/shared/hooks/useRegionalFormatSettings', () => ({ useRegionalFormatSettings: () => null }))
vi.mock('@nidus/shared/context/FieldHelpContext', () => ({
  FieldHelpScope: ({ children }) => children,
  useFieldHelpEntry: () => null,
  useFieldHelpScope: () => null,
}))
vi.mock('@nidus/shared/context/ThemeContext', () => ({ useThemeContext: () => ({ theme: 'dark', toggleTheme: () => {} }), useTheme: () => ({ theme: 'dark', toggleTheme: () => {} }), ThemeProvider: ({ children }) => children }))
vi.mock('@nidus/shared/context/UnsavedChangesContext', () => ({ useUnsavedChangesGuard: () => ({ confirmDiscard: (go) => go() }) }))
const showSuccess = vi.fn()
vi.mock('@nidus/shared/hooks/useSuccessModal', () => ({ useSuccessModal: () => ({ showSuccess, modal: null }) }))
vi.mock('../../ConfirmDialog.jsx', () => ({ useConfirmDialog: () => ({ confirm: async () => true, dialog: null }) }))
vi.mock('../../ExportRecordMenu.jsx', () => ({ default: () => null }))
vi.mock('@nidus/shared/donorReporting/donorService.js', async (importOriginal) => {
  const real = await importOriginal()
  const names = ['getReport', 'saveReport', 'submitReport', 'decideReport', 'openCorrection', 'publishToPortal', 'getTemplate', 'saveTemplate',
    'copyTemplate', 'deleteTemplate']
  return { ...real, ...Object.fromEntries(names.map((n) => [n, (...a) => API[n](...a)])) }
})

import DonorReportView from '../DonorReportView.jsx'
import DonorReportPage from '../DonorReportPage.jsx'
import TemplatePage from '../TemplatePage.jsx'

const SECTIONS = [
  { key: 'summary', kind: 'summary', label: 'Summary' },
  { key: 'results', kind: 'results', label: 'Results' },
  { key: 'financial', kind: 'financial', label: 'Financial report' },
  { key: 'beneficiaries', kind: 'beneficiaries', label: 'People reached' },
  { key: 'annexes', kind: 'annexes', label: 'Annexes' },
]
const MODEL = {
  id: 'r1', reference: 'DRP-0001', version: 1, status: 'submitted',
  project: { id: 'proj1', code: 'PRJ-1', name: 'Water project' },
  grant: { display_id: 'GRT-0001', title: 'Clean water grant', donor: 'Example Foundation' },
  period: { number: 1, start: '2026-04-01', end: '2026-09-30', due: '2026-10-30' },
  setup: { grant_currency: 'USD', spending_currency: 'USD' },
  sections: SECTIONS,
  indicators: [{ indicator_record_id: 'i1', code: 'IND-1', name: 'People with clean water', baseline: 0, target: 1000, period_value: 150, to_date: 350, achieved_pct: 35, rollup: 'sum' }],
  spend: [{ line_name: 'Staff', budget: 600000, period_spend: 110000, period_spend_grant: 110000, to_date: 170000, pct_spent: 28.3 }],
  spend_totals: { budget: 600000, to_date: 170000 },
  beneficiaries: { women: 40, men: 30, girls: 0, boys: 5, disability: 2, total: 75 },
  narratives: { summary: 'Enrolment rose in both districts.' },
  risks: [], approvals: [], annexes: [], versions: [], portals: [], problems: [],
  rate: 1, elapsed_pct: 50, threshold_pct: 10,
  permissions: { can_edit: false, can_submit: false, can_approve_results: true, can_approve_finance: false },
}

function at(path, element, route) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes><Route path={route} element={element} /></Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  for (const k of Object.keys(API)) delete API[k]
  showSuccess.mockReset()
  CONFIG.app = 'platform'
})

describe('DonorReportView (guest portal)', () => {
  it('shows the sections in template order, without the annexes section', () => {
    const snapshot = { ...MODEL, setup: undefined, grant_currency: 'USD', spending_currency: 'USD', kind: 'donor' }
    render(<DonorReportView model={snapshot} title="Clean water grant — report 1" />)
    expect(screen.getByText('Enrolment rose in both districts.')).toBeTruthy()
    expect(screen.getByText('IND-1 People with clean water')).toBeTruthy()
    expect(screen.getByText('Staff')).toBeTruthy()
    expect(screen.getByText('People reached')).toBeTruthy()
    expect(screen.queryByText('Annexes')).toBeNull()
    expect(screen.getByRole('button', { name: 'Workbook' })).toBeTruthy()
  })
  it('renders nothing without a snapshot', () => {
    const { container } = render(<DonorReportView model={null} />)
    expect(container.innerHTML).toBe('')
  })
})

describe('DonorReportPage', () => {
  it('lets only the allowed approver decide, and only with a comment', async () => {
    API.getReport = vi.fn(async () => MODEL)
    API.decideReport = vi.fn(async () => ({ ok: true, status: 'submitted' }))
    at('/pm/reporting/donor-reports/DRP-0001', <DonorReportPage mode="view" />, '/pm/reporting/donor-reports/:ref')
    await screen.findByText('Sign-off')
    const decideButtons = screen.getAllByRole('button', { name: 'Decide' })
    expect(decideButtons).toHaveLength(1)
    fireEvent.click(decideButtons[0])
    const approve = screen.getByRole('button', { name: 'Approve' })
    expect(approve.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText(/Comment/), { target: { value: 'Results checked' } })
    expect(approve.disabled).toBe(false)
    fireEvent.click(approve)
    await waitFor(() => expect(API.decideReport).toHaveBeenCalledWith(expect.anything(), 'r1', 'results', 'approve', 'Results checked'))
    await waitFor(() => expect(showSuccess).toHaveBeenCalled())
  })
  it('after Save draft and OK, the view shows what was saved and Submit is enabled (DR-01 regression)', async () => {
    const draft = { ...MODEL, status: 'draft', narratives: {}, problems: ['Write the summary.'], permissions: { can_edit: true, can_submit: true } }
    const saved = { ...draft, narratives: { summary: 'Saved summary text.' }, problems: [] }
    let current = draft
    API.getReport = vi.fn(async () => current)
    API.saveReport = vi.fn(async () => { current = saved; return { ok: true, reference: 'DRP-0001', problems: [] } })
    render(
      <MemoryRouter initialEntries={['/donor-reports/DRP-0001/edit']}>
        <Routes>
          <Route path="/donor-reports/:ref" element={<DonorReportPage mode="view" />} />
          <Route path="/donor-reports/:ref/edit" element={<DonorReportPage mode="edit" />} />
        </Routes>
      </MemoryRouter>,
    )
    await screen.findByRole('button', { name: 'Save draft' })
    fireEvent.change(document.getElementById('dr-n-summary'), { target: { value: 'Saved summary text.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }))
    await waitFor(() => expect(showSuccess).toHaveBeenCalled())
    act(() => showSuccess.mock.calls[0][0].onOk())
    const submit = await screen.findByRole('button', { name: 'Submit' })
    expect(screen.getByText('Saved summary text.').tagName).toBe('P')
    expect(submit.disabled).toBe(false)
  })
  it('shows the module-off message', async () => {
    API.getReport = vi.fn(async () => { const e = new Error('off'); e.reason = 'module_off'; throw e })
    at('/pm/reporting/donor-reports/DRP-0001', <DonorReportPage mode="view" />, '/pm/reporting/donor-reports/:ref')
    await waitFor(() => expect(screen.getByText(/not switched on|not available/i)).toBeTruthy())
  })
})

describe('TemplatePage', () => {
  it('refuses two results sections before saving', async () => {
    API.saveTemplate = vi.fn(async () => ({ ok: true, id: 't9' }))
    at('/pmo/admin/donor-report-templates/create', <TemplatePage mode="create" />, '/pmo/admin/donor-report-templates/create')
    const name = await screen.findByLabelText(/^Name/)
    fireEvent.change(name, { target: { value: 'Example Foundation quarterly report' } })
    fireEvent.click(screen.getByRole('button', { name: /Add section/ }))
    expect(screen.getByDisplayValue('New section')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Section 4 type'), { target: { value: 'results' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await screen.findByText(/can appear only once/)
    expect(API.saveTemplate).not.toHaveBeenCalled()
  })
  it('saves a valid template and confirms with its name', async () => {
    API.saveTemplate = vi.fn(async () => ({ ok: true, id: 't9', name: 'Example Foundation quarterly report' }))
    at('/pmo/admin/donor-report-templates/create', <TemplatePage mode="create" />, '/pmo/admin/donor-report-templates/create')
    fireEvent.change(await screen.findByLabelText(/^Name/), { target: { value: 'Example Foundation quarterly report' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(API.saveTemplate).toHaveBeenCalledWith(expect.anything(), null, expect.objectContaining({ name: 'Example Foundation quarterly report', frequency_months: 6 })))
    await waitFor(() => expect(showSuccess).toHaveBeenCalledWith(expect.objectContaining({ operation: 'created' })))
  })
})
