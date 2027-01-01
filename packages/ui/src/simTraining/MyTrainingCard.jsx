/**
 * v1373 — "Set by your instructor" card for the Simulator dashboard and Learning page (plan slices 2–3).
 * Shows only to a learner who holds a seat on a team (T4 notice, open assignments, next due date, competence
 * summary) and links to My training. Shows nothing when the module is off, on an error, or without a seat.
 */
import { Link } from 'react-router-dom'
import * as api from '@nidus/shared/simTraining/trainingService.js'
import { AssignmentChip, muted, panel, smallBtn, useDates, useTrainingLoad } from './common.jsx'

export default function MyTrainingCard() {
  const dates = useDates(null)
  const got = useTrainingLoad((d) => api.getMyTraining(d, null), [])
  const d = got.data
  if (!d || !d.on_team) return null
  const open = (d.assignments || []).filter((a) => a.status !== 'done')
    .sort((a, b) => String(a.due_date || '9999').localeCompare(String(b.due_date || '9999')))
  const next = open[0]

  return (
    <section className={`${panel} p-4 mb-6 text-gray-900 dark:text-gray-100`} aria-label="Set by your instructor">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-base font-semibold">Set by your instructor</h2>
        <Link to={`${api.TRAINING_BASE}/my`} className={`${smallBtn} ml-auto`}>Open My training</Link>
      </div>
      <p className={`mt-1 text-sm ${muted}`}>
        {open.length === 0 ? 'No open assignments.' : `${open.length} open assignment${open.length === 1 ? '' : 's'}.`}
        {next && <> Next: <span className="font-medium text-gray-900 dark:text-gray-100">{next.title}</span>{next.due_date ? `, due ${dates.date(next.due_date)}` : ''} <AssignmentChip status={next.status} /></>}
      </p>
      {d.competence && <p className="mt-1 text-sm text-gray-800 dark:text-gray-200">{api.competenceSummary(d.competence)}</p>}
      <p className={`mt-2 text-xs ${muted}`}>Your team&apos;s owner and instructors can see your results while you hold this seat.</p>
    </section>
  )
}
