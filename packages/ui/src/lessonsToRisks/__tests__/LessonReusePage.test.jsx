/**
 * v1367 — Lesson Reuse page: count cards filter the list (rule 64), ?filter= pre-filters,
 * Promote only for PMO admins, the module-off notice.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

vi.mock('@nidus/supabase', () => ({ platformDb: {}, simDb: {} }))
const { CONFIG, access, state } = vi.hoisted(() => ({
  CONFIG: { app: 'platform', db: {} },
  access: { available: true, loading: false },
  state: { data: null },
}))
vi.mock('@nidus/shared/hooks/useModuleAccess', () => ({ useModuleAccess: () => access, default: () => access }))
vi.mock('@nidus/shared/context/AppConfigContext.jsx', async () => ({ useAppConfig: () => CONFIG, default: (await import('react')).createContext(CONFIG) }))
vi.mock('@nidus/shared/hooks/useRegionalFormatSettings', () => ({ useRegionalFormatSettings: () => null }))
vi.mock('@nidus/shared/context/FieldHelpContext', () => ({
  FieldHelpScope: ({ children }) => children,
  useFieldHelpEntry: () => null,
  useFieldHelpScope: () => null,
}))
vi.mock('@nidus/shared/context/UnsavedChangesContext', () => ({
  useUnsavedChangesGuard: () => ({ confirmDiscard: (fn) => fn?.(), requestNavigation: vi.fn(), confirmBack: vi.fn() }),
}))
vi.mock('@nidus/shared/hooks/useSuccessModal', () => ({ useSuccessModal: () => ({ showSuccess: vi.fn(), modal: null }) }))
vi.mock('@nidus/shared/services/lessonsToRisksService', async (orig) => {
  const real = await orig()
  return { ...real, getReuse: vi.fn(async () => state.data), promoteLesson: vi.fn(async () => ({})) }
})

import LessonReusePage from '../LessonReusePage.jsx'

const ROWS = [
  { source: 'lesson', lesson_id: 'a', lesson_ref: 'LL-1', title: 'Supplier late', source_project_name: 'Depot', kind: 'risk', used_on: 3, dismissed: 0, promoted: false },
  { source: 'lesson', lesson_id: 'b', lesson_ref: 'LL-2', title: 'Permits slow', source_project_name: 'Depot', kind: 'risk', used_on: 0, dismissed: 2, not_relevant: 2, promoted: false },
  { source: 'lesson', lesson_id: 'c', lesson_ref: 'LL-3', title: 'Prototype early', source_project_name: 'Portal', kind: 'tip', used_on: 0, dismissed: 0, promoted: false },
]

const renderAt = (url = '/pmo/oversight/lesson-reuse') =>
  render(<MemoryRouter initialEntries={[url]}><LessonReusePage /></MemoryRouter>)

describe('LessonReusePage', () => {
  beforeEach(() => {
    access.available = true
    localStorage.clear()
    state.data = { promote_threshold: 3, can_promote: true, rows: ROWS }
  })

  it('lists every lesson and filters when a count card is chosen', async () => {
    renderAt()
    expect((await screen.findAllByText('Prototype early')).length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('button', { name: /Often dismissed\s*1/ }))
    await waitFor(() => expect(screen.queryAllByText('Prototype early')).toHaveLength(0))
    expect(screen.getAllByText('Permits slow').length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('button', { name: 'Show all' }))
    await waitFor(() => expect(screen.getAllByText('Prototype early').length).toBeGreaterThan(0))
  })

  it('pre-filters from ?filter=suggest_promote', async () => {
    renderAt('/pmo/oversight/lesson-reuse?filter=suggest_promote')
    await waitFor(() => expect(screen.getAllByText('Supplier late').length).toBeGreaterThan(0))
    expect(screen.queryAllByText('Permits slow')).toHaveLength(0)
  })

  it('offers Promote only when the reader can promote', async () => {
    renderAt()
    expect((await screen.findAllByRole('button', { name: 'Promote' })).length).toBeGreaterThan(0)
  })

  it('hides Promote for a portfolio manager', async () => {
    state.data = { ...state.data, can_promote: false }
    renderAt()
    expect((await screen.findAllByText('Supplier late')).length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: 'Promote' })).toBeNull()
  })

  it('shows the module-off notice', () => {
    access.available = false
    renderAt()
    expect(screen.queryByRole('tab', { name: 'Lesson reuse' })).toBeNull()
  })
})
