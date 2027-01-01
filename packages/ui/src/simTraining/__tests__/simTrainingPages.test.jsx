/**
 * v1373 — training team pages: no-team state offers Buy team seats; module off; certificate confirmation needs a
 * comment (rule 53); cohort create sends the chosen learners; assignment create refuses without a scenario; learner
 * revoke needs a reason; bulk invite shows row problems and sends only after a clean check; public verify shows
 * Revoked.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

vi.mock('@nidus/supabase', () => ({ platformDb: {}, simDb: {} }))
const { CONFIG, API } = vi.hoisted(() => ({ CONFIG: { app: 'simulator', db: {} }, API: {} }))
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
vi.mock('../../SimpleRecordList', () => ({
  default: ({ rows, columns }) => (
    <ul data-testid="list">{rows.map((r) => <li key={r.id}>{columns.map((c) => <span key={c.key}>{c.render ? c.render(r) : String(r[c.key] ?? '')} </span>)}</li>)}</ul>
  ),
}))
vi.mock('@nidus/shared/simTraining/trainingService.js', async (importOriginal) => {
  const real = await importOriginal()
  const names = ['getMyTeams', 'getTeam', 'decideCertificate', 'getCohort', 'saveCohort', 'getAssignmentOptions', 'saveAssignment',
    'getLearner', 'revokeCertificate', 'inviteBulk', 'verifyCertificate', 'getLearners', 'getMyTraining']
  return { ...real, ...Object.fromEntries(names.map((n) => [n, (...a) => API[n](...a)])) }
})

import TrainingTeamPage from '../TrainingTeamPage.jsx'
import CohortPage from '../CohortPage.jsx'
import AssignmentPage from '../AssignmentPage.jsx'
import LearnerPage from '../LearnerPage.jsx'
import BulkInvitePage from '../BulkInvitePage.jsx'
import VerifyCertificatePage from '../VerifyCertificatePage.jsx'
import MyTrainingCard from '../MyTrainingCard.jsx'

const TEAM = {
  ok: true, role: 'owner',
  team: { id: 't1', name: 'Example Training Academy', status: 'active', seat_limit: 10, seats_used: 2, billing_cycle: 'monthly', expires_at: '2027-02-01', owner_name: 'Head of Training', writable: true },
  instructors: [], seats: [{ id: 's1', name: 'Trainee Analyst', email: 'trainee.analyst@company.example', status: 'invited' }],
  cohorts: [{ id: 'c1', reference: 'SCOH-0001', name: 'Spring intake', members: 1, assignments: 0 }],
  assignments: [], payments: [], instructor_candidates: [{ id: 'i1', name: 'Course Tutor' }],
  requests: [{ id: 'q1', learner_name: 'Trainee Analyst', certificate: 'Project Manager Practitioner', score: 82, created_at: '2027-01-01' }],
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
})

describe('TrainingTeamPage', () => {
  it('offers Buy team seats when I have no team', async () => {
    API.getMyTeams = async () => ({ ok: true, teams: [], my_seats: [], settings: { min_seats: 5 }, prices: [] })
    at('/t', <TrainingTeamPage />, '/t')
    expect(await screen.findByText(/from 5 seats/)).toBeTruthy()
    expect(screen.getAllByRole('link', { name: 'Buy team seats' }).length).toBeGreaterThan(0)
  })

  it('shows the module-off notice', async () => {
    API.getMyTeams = async () => { throw Object.assign(new Error('off'), { reason: 'module_off' }) }
    at('/t', <TrainingTeamPage />, '/t')
    expect(await screen.findByText(/not switched on/)).toBeTruthy()
  })

  it('needs a comment before a certificate can be confirmed', async () => {
    API.getMyTeams = async () => ({ ok: true, teams: [{ id: 't1', name: 'Example Training Academy', role: 'owner' }], settings: {}, prices: [] })
    API.getTeam = async () => TEAM
    API.decideCertificate = vi.fn(async () => ({ ok: true }))
    at('/t?tab=confirm', <TrainingTeamPage />, '/t')
    const confirmBtn = await screen.findByRole('button', { name: 'Confirm certificate' })
    expect(confirmBtn.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Comment (required)'), { target: { value: 'Strong risk handling.' } })
    fireEvent.click(confirmBtn)
    await waitFor(() => expect(API.decideCertificate).toHaveBeenCalledWith(CONFIG.db, 'q1', true, 'Strong risk handling.'))
    expect(showSuccess).toHaveBeenCalled()
  })
})

describe('CohortPage', () => {
  it('creates a cohort with the chosen learners and instructors', async () => {
    API.getTeam = async () => TEAM
    API.saveCohort = vi.fn(async () => ({ ok: true, id: 'c9', reference: 'SCOH-0009' }))
    at('/c/new?team=t1', <CohortPage mode="create" />, '/c/new')
    fireEvent.change(await screen.findByLabelText(/^Name/), { target: { value: 'Autumn intake' } })
    fireEvent.click(screen.getByLabelText(/Trainee Analyst/))
    fireEvent.click(screen.getByLabelText('Course Tutor'))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(API.saveCohort).toHaveBeenCalled())
    const [, teamId, cohortId, payload] = API.saveCohort.mock.calls[0]
    expect(teamId).toBe('t1')
    expect(cohortId).toBeNull()
    expect(payload).toMatchObject({ name: 'Autumn intake', seat_ids: ['s1'], instructor_ids: ['i1'] })
    expect(showSuccess.mock.calls[0][0]).toMatchObject({ recordId: 'SCOH-0009', operation: 'created' })
  })
})

describe('AssignmentPage', () => {
  it('refuses to save a scenario assignment without a scenario', async () => {
    API.getAssignmentOptions = async () => ({ ok: true, paths: [], scenarios: [{ id: 'sc1', name: 'Budget overrun' }], roles: ['project_manager'] })
    API.getCohort = async () => ({ ok: true, cohort: { id: 'c1', team_id: 't1' } })
    API.getTeam = async () => TEAM
    API.saveAssignment = vi.fn()
    at('/a/new?cohort=SCOH-0001', <AssignmentPage mode="create" />, '/a/new')
    fireEvent.change(await screen.findByLabelText(/^Title/), { target: { value: 'First run' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Choose a scenario.')).toBeTruthy()
    expect(API.saveAssignment).not.toHaveBeenCalled()
  })
})

describe('LearnerPage', () => {
  it('needs a reason before a certificate is revoked', async () => {
    API.getLearner = async () => ({
      ok: true, seat: { id: 's1', name: 'Trainee Analyst', email: 'trainee.analyst@company.example', status: 'claimed', cohorts: [] },
      window: { from: '2027-01-01', to: null }, competence_role: 'project_manager', roles: ['project_manager'],
      competence: { method: 'none', competencies: [] }, runs: [], paths: [], assignments: [],
      certificates: [{ id: 'ce1', name: 'Project Manager Practitioner', number: 'SIM-PMP-0001', issue_date: '2027-01-01', status: 'valid', can_revoke: true }],
    })
    API.revokeCertificate = vi.fn(async () => ({ ok: true }))
    at('/l/s1', <LearnerPage />, '/l/:seatId')
    fireEvent.click(await screen.findByRole('button', { name: 'Revoke' }))
    const btn = screen.getByRole('button', { name: 'Revoke certificate' })
    expect(btn.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText(/Why is/), { target: { value: 'Issued in error.' } })
    fireEvent.click(btn)
    await waitFor(() => expect(API.revokeCertificate).toHaveBeenCalledWith(CONFIG.db, 'ce1', 'Issued in error.'))
  })
})

describe('BulkInvitePage', () => {
  it('shows row problems and only sends after a clean check', async () => {
    API.inviteBulk = vi.fn(async (db, team, rows, apply) => (apply
      ? { ok: true, applied: true, invited: 1, rows: [] }
      : rows.length === 2
        ? { ok: false, reason: 'rows_invalid', problems: 1, rows: [{ row: 1, email: 'a@company.example' }, { row: 2, email: 'bad', problem: 'email_invalid' }] }
        : { ok: true, problems: 0, seats_left_after: 7, rows: [{ row: 1, email: 'a@company.example' }] }))
    at('/i?team=t1', <BulkInvitePage />, '/i')
    fireEvent.change(screen.getByLabelText(/Or paste/), { target: { value: 'a@company.example, Learner A\nbad' } })
    fireEvent.click(screen.getByRole('button', { name: 'Use pasted list' }))
    fireEvent.click(screen.getByRole('button', { name: 'Check the list' }))
    expect(await screen.findByText(/1 of 2 rows have problems/)).toBeTruthy()
    expect(screen.getByRole('button', { name: /Send 2 invitations/ }).disabled).toBe(true)

    fireEvent.change(screen.getByLabelText(/Or paste/), { target: { value: 'a@company.example, Learner A' } })
    fireEvent.click(screen.getByRole('button', { name: 'Use pasted list' }))
    fireEvent.click(screen.getByRole('button', { name: 'Check the list' }))
    const send = await screen.findByRole('button', { name: /Send 1 invitations/ })
    expect(send.disabled).toBe(false)
    fireEvent.click(send)
    await waitFor(() => expect(API.inviteBulk).toHaveBeenLastCalledWith(CONFIG.db, 't1', [{ email: 'a@company.example', name: 'Learner A', cohorts: [] }], true))
    expect(showSuccess).toHaveBeenCalled()
  })
})

describe('VerifyCertificatePage', () => {
  it('shows a revoked certificate as revoked', async () => {
    API.verifyCertificate = async () => ({ ok: true, certificate: { number: 'SIM-PMP-0001', title: 'Project Manager Practitioner', learner_name: 'Trainee Analyst', issue_date: '2027-01-01', status: 'revoked', revoked_at: '2027-01-05', competencies: [] } })
    at('/verify/SIM-PMP-0001', <VerifyCertificatePage />, '/verify/:number')
    expect(await screen.findByText('Revoked')).toBeTruthy()
    expect(screen.getByText(/no longer valid/)).toBeTruthy()
  })
})

describe('MyTrainingCard', () => {
  it('shows nothing without a team seat', async () => {
    API.getMyTraining = vi.fn().mockResolvedValue({ ok: true, on_team: false, assignments: [] })
    const { container } = at('/', <MyTrainingCard />, '/')
    await waitFor(() => expect(API.getMyTraining).toHaveBeenCalled())
    expect(container.textContent).toBe('')
  })

  it('shows open assignments, the next one and the results notice on a team', async () => {
    API.getMyTraining = vi.fn().mockResolvedValue({
      ok: true, on_team: true,
      assignments: [
        { id: 'a1', title: 'Risk basics', status: 'not_started', due_date: '2027-02-01' },
        { id: 'a2', title: 'Done one', status: 'done', due_date: '2027-01-10' },
      ],
    })
    at('/', <MyTrainingCard />, '/')
    expect(await screen.findByText('Set by your instructor')).toBeTruthy()
    expect(screen.getByText(/1 open assignment\./)).toBeTruthy()
    expect(screen.getByText('Risk basics')).toBeTruthy()
    expect(screen.getByText(/can see your results while you hold this seat/)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Open My training' }).getAttribute('href')).toBe('/simulator/practice-training-team/my')
  })
})
