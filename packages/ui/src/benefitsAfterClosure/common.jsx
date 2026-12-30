/**
 * v1368 — shared bits of the Benefits after closure pages (theme-aware, rule 28.1).
 */
import { useNavigate } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { dueStateLabel, dueStateTone } from '@nidus/shared/services/benefitsAfterClosureService'

export const muted = 'text-gray-500 dark:text-gray-400'
export const inputClass =
  'w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 text-sm'
export const primaryBtn =
  'inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed'
export const secondaryBtn =
  'inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-100 text-sm hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50'
export const dangerBtn =
  'inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-red-600 text-white text-sm font-medium hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed'
export const panel = 'rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900'

/** Today as YYYY-MM-DD in the browser's calendar (the server checks with the project's time zone). */
export function localToday() {
  const d = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function ModuleOff() {
  return (
    <div className={`${panel} p-6 text-sm text-gray-700 dark:text-gray-300`}>
      Benefits after closure is not switched on for your organisation. Ask your account owner about adding it to your plan.
    </div>
  )
}

export function DueBadge({ state }) {
  if (!state) return <span className={muted}>—</span>
  return (
    <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${dueStateTone(state)}`}>
      {dueStateLabel(state)}
    </span>
  )
}

/** Rule 73: browser history, never a hard-coded path. */
export function BackButton({ label = 'Back' }) {
  const navigate = useNavigate()
  return (
    <button
      type="button"
      onClick={() => navigate(-1)}
      className="text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white mb-4 flex items-center gap-2"
    >
      <ArrowLeft className="h-4 w-4" />
      {label}
    </button>
  )
}
