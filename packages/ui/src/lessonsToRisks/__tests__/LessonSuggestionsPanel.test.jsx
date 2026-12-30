/**
 * v1367 — the suggestions panel: risks and tips lists, "Add as risk", dismiss needs a reason,
 * read-only readers see no actions, hidden when the module is off.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

vi.mock('@nidus/supabase', () => ({ platformDb: {}, simDb: {} }))
const access = { available: true, loading: false }
vi.mock('@nidus/shared/hooks/useModuleAccess', () => ({ useModuleAccess: () => access, default: () => access }))
const { DB, CONFIG } = vi.hoisted(() => { const DB = {}; return { DB, CONFIG: { app: 'platform', db: DB } } })
vi.mock('@nidus/shared/context/AppConfigContext.jsx', async () => ({ useAppConfig: () => CONFIG, default: (await import('react')).createContext(CONFIG) }))
vi.mock('@nidus/shared/hooks/useRegionalFormatSettings', () => ({ useRegionalFormatSettings: () => null }))
vi.mock('@nidus/shared/context/FieldHelpContext', () => ({
  FieldHelpScope: ({ children }) => children,
  useFieldHelpEntry: () => null,
  useFieldHelpScope: () => null,
}))

const state = { data: null }
const dismissLesson = vi.fn(async () => ({}))
vi.mock('@nidus/shared/services/lessonsToRisksService', async (orig) => {
  const real = await orig()
  return {
    ...real,
    getSuggestions: vi.fn(async () => state.data),
    dismissLesson: (...args) => dismissLesson(...args),
    restoreLesson: vi.fn(async () => ({})),
  }
})

import LessonSuggestionsPanel from '../LessonSuggestionsPanel.jsx'

const RISK = { source: 'lesson', lesson_id: 'l1', lesson_ref: 'LL-0001', title: 'Key supplier delivered late', source_project_name: 'Depot Upgrade', summary: 'Six weeks late', reasons: ['similar_words', 'same_industry'], score: 0.82 }
const TIP = { source: 'lesson', lesson_id: 'l2', lesson_ref: 'LL-0002', title: 'Weekly risk review', source_project_name: 'Depot Upgrade', reasons: [], score: 0.5 }

describe('LessonSuggestionsPanel', () => {
  beforeEach(() => {
    access.available = true
    localStorage.clear()
    dismissLesson.mockClear()
    state.data = { can_act: true, risks: [RISK], tips: [TIP], accepted_count: 0, dismissed_count: 0 }
  })

  it('lists suggested risks with why they match, and tips on their own tab', async () => {
    render(<LessonSuggestionsPanel projectRef="PRJ-1" onAccept={() => {}} />)
    expect((await screen.findAllByText('Key supplier delivered late')).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/82%/).length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('tab', { name: /Tips from similar projects/ }))
    expect((await screen.findAllByText('Weekly risk review')).length).toBeGreaterThan(0)
  })

  it('Add as risk passes the lesson reference', async () => {
    const onAccept = vi.fn()
    render(<LessonSuggestionsPanel projectRef="PRJ-1" onAccept={onAccept} />)
    fireEvent.click((await screen.findAllByRole('button', { name: 'Add as risk' }))[0])
    expect(onAccept).toHaveBeenCalledWith('LL-0001')
  })

  it('dismiss needs a reason and then saves', async () => {
    render(<LessonSuggestionsPanel projectRef="PRJ-1" onAccept={() => {}} />)
    fireEvent.click((await screen.findAllByRole('button', { name: /Dismiss/ }))[0])
    const confirmBtn = () => screen.getAllByRole('button', { name: /^Dismiss$/ }).at(-1)
    await screen.findByText('Dismiss this lesson')
    const confirm = confirmBtn()
    expect(confirm).toBeDisabled()
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: 'not_relevant' } })
    fireEvent.click(confirmBtn())
    await waitFor(() => expect(dismissLesson).toHaveBeenCalledWith(DB, 'PRJ-1', 'LL-0001', 'not_relevant', ''))
  })

  it('read-only readers see no actions', async () => {
    state.data = { ...state.data, can_act: false }
    render(<LessonSuggestionsPanel projectRef="PRJ-1" onAccept={() => {}} />)
    expect((await screen.findAllByText('Key supplier delivered late')).length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: 'Add as risk' })).toBeNull()
    expect(screen.getByText(/You can read these/)).toBeInTheDocument()
  })

  it('renders nothing when the module is off', () => {
    access.available = false
    const { container } = render(<LessonSuggestionsPanel projectRef="PRJ-1" onAccept={() => {}} />)
    expect(container).toBeEmptyDOMElement()
  })
})
