/**
 * v1369 — shared bits of the offline field capture pages (theme-aware, rule 28.1).
 */
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, WifiOff } from 'lucide-react'
import { STATE_LABELS } from '@nidus/shared/fieldCapture/outbox.js'

export const muted = 'text-gray-500 dark:text-gray-400'
export const inputClass =
  'w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 text-sm'
export const primaryBtn =
  'inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed'
export const secondaryBtn =
  'inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-100 text-sm hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50'
export const smallBtn =
  'inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-100 text-xs hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50'
export const panel = 'rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900'

/** Base path of the Offline & sync pages per app. */
export function offlineBase(app) {
  if (app === 'simulator') return '/simulator/offline-sync'
  if (app === 'planner') return '/app/offline-sync'
  return '/platform/offline-sync'
}

export function ModuleOff() {
  return (
    <div className={`${panel} p-6 text-sm text-gray-700 dark:text-gray-300`}>
      Offline field capture is not switched on for your organisation. Ask your account owner about adding it to your plan.
    </div>
  )
}

const STATE_TONES = {
  waiting: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
  sending: 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200',
  sent: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200',
  attention: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200',
}

export function StateBadge({ state }) {
  if (!state) return null
  return (
    <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${STATE_TONES[state] || STATE_TONES.waiting}`}>
      {STATE_LABELS[state] || state}
    </span>
  )
}

export function OfflineBanner({ practise = false }) {
  return (
    <div role="status" className="flex items-center gap-2 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/30 px-3 py-2 text-sm text-amber-900 dark:text-amber-100">
      <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
      {practise
        ? 'Practise offline is on: changes are kept on this device and wait to sync, as with no signal.'
        : 'You are offline. Changes are kept on this device and sync when the signal returns.'}
    </div>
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

/** Short date and time in the browser's locale (offline pages cannot load regional settings). */
export function formatWhen(iso) {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}
