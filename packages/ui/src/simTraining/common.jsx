/**
 * v1373 — shared bits of the Simulator training team pages (theme-aware, rule 28.1). Styles, back button, chips and
 * regional dates are the portal ones so module pages look the same.
 */
import { useEffect, useState } from 'react'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import * as api from '@nidus/shared/simTraining/trainingService.js'
import { Chip, muted, panel } from '../portalEvidence/common.jsx'

export { MODULE_CODE } from '@nidus/shared/simTraining/trainingService.js'
export {
  BackButton, Chip, ErrorLine, PageTitle, dangerBtn, inputClass, muted, panel, primaryBtn, secondaryBtn, smallBtn,
  useDates, useHelpSchema,
} from '../portalEvidence/common.jsx'
export { Fact, Section, MiniTable } from '../donorReporting/common.jsx'

export function ModuleOff() {
  return (
    <div className={`${panel} p-6 text-sm text-gray-700 dark:text-gray-300`}>
      Training teams are not switched on in the Simulator yet. Please check back later.
    </div>
  )
}

export const LevelChip = ({ level }) => <Chip tone={api.LEVEL_TONES[level] || 'grey'}>{api.levelLabel(level)}</Chip>
export const AssignmentChip = ({ status }) => (
  <Chip tone={api.ASSIGNMENT_TONES[status] || 'grey'}>{api.ASSIGNMENT_STATUS[status] || status || '—'}</Chip>
)
export const SeatChip = ({ status }) => <Chip tone={api.SEAT_TONES[status] || 'grey'}>{api.SEAT_STATUS[status] || status}</Chip>
export const TeamChip = ({ status }) => (
  <Chip tone={status === 'active' ? 'green' : status === 'grace' ? 'amber' : 'grey'}>{api.TEAM_STATUS[status] || status}</Chip>
)

/** A tab strip driven by the caller (theme-aware). */
export function TabBar({ tabs, value, onChange, label }) {
  return (
    <div role="tablist" aria-label={label} className="flex flex-wrap gap-1 border-b border-gray-200 dark:border-gray-700">
      {tabs.map((t) => (
        <button
          key={t.value}
          type="button"
          role="tab"
          aria-selected={value === t.value}
          onClick={() => onChange(t.value)}
          className={`px-3 py-2 text-sm font-medium border-b-2 -mb-px ${value === t.value
            ? 'border-blue-600 text-blue-700 dark:text-blue-300'
            : 'border-transparent text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'}`}
        >
          {t.label}
        </button>
      ))}
    </div>
  )
}

/** Competencies of one person as a small table with level chips. */
export function CompetenceTable({ competence }) {
  if (!competence) return <p className={`text-sm ${muted}`}>No results yet.</p>
  const list = competence.competencies || []
  return (
    <div className="space-y-2">
      <p className="text-sm text-gray-800 dark:text-gray-200">{api.competenceSummary(competence)}</p>
      {list.length > 0 && (
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead>
              <tr className="border-b border-gray-200 dark:border-gray-700">
                <th scope="col" className="px-2 py-1.5 text-left font-medium text-gray-600 dark:text-gray-300">Competency</th>
                <th scope="col" className="px-2 py-1.5 text-left font-medium text-gray-600 dark:text-gray-300">Level</th>
                <th scope="col" className="px-2 py-1.5 text-right font-medium text-gray-600 dark:text-gray-300">Ratings</th>
              </tr>
            </thead>
            <tbody>
              {list.map((c) => (
                <tr key={c.key} className="border-b border-gray-100 dark:border-gray-800 last:border-0">
                  <td className="px-2 py-1.5 text-gray-900 dark:text-gray-100">{c.label}</td>
                  <td className="px-2 py-1.5"><LevelChip level={c.level} /></td>
                  <td className="px-2 py-1.5 text-right tabular-nums text-gray-900 dark:text-gray-100">{c.ratings ?? 0}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

/**
 * Loads one server answer and tracks loading / module off / error. `fetcher(db)` returns the answer.
 * Answers { data, error, moduleOff, loading, reload }.
 */
export function useTrainingLoad(fetcher, deps) {
  const { db } = useAppConfig()
  const [state, setState] = useState({ data: null, error: '', moduleOff: false, loading: true })
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let cancelled = false
    Promise.resolve()
      .then(() => {
        if (!cancelled) setState((s) => ({ ...s, loading: true, error: '' }))
        return fetcher(db)
      })
      .then((data) => { if (!cancelled) setState({ data, error: '', moduleOff: false, loading: false }) })
      .catch((e) => {
        if (!cancelled) setState({ data: null, error: e.reason === 'module_off' ? '' : e.message, moduleOff: e.reason === 'module_off', loading: false })
      })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, tick, ...deps])
  return { ...state, reload: () => setTick((n) => n + 1) }
}
