/**
 * v1365 — pieces shared by the Early Warning screens (project page, warning detail, PMO overview,
 * organisation thresholds). Platform, Simulator and Planner all render these screens; the app's own
 * database client comes from AppConfigContext (platformDb / simDb), the routes from PlanningContext.
 */
import { AlertTriangle } from 'lucide-react'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { useModuleAccess } from '@nidus/shared/hooks/useModuleAccess'
import { formatRegionalDate } from '@nidus/shared/utils/formatRegionalSettings'
import { formatRegionalDateTime } from '@nidus/shared/utils/registerDateTime'

export function useEarlyWarningDb() {
  const { db, app } = useAppConfig()
  return { db, app }
}

/** D6: the module may be off for this organisation (menus are hidden then, but a link may still arrive). */
export function useEarlyWarningAccess() {
  return useModuleAccess('early_warning')
}

export function ModuleOffNotice() {
  return (
    <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-6 text-sm text-gray-700 dark:text-gray-300">
      Early Warning is not switched on for your organisation. Ask your account owner about adding it to your plan.
    </div>
  )
}

export function ErrorNotice({ message }) {
  if (!message) return null
  return (
    <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/30 p-3 text-sm text-red-800 dark:text-red-200">
      <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" aria-hidden="true" />
      <span>{message}</span>
    </div>
  )
}

export function fmtDate(value, settings) {
  return value ? formatRegionalDate(value, settings) : '—'
}

export function fmtDateTime(value, settings) {
  return value ? formatRegionalDateTime(value, settings) : '—'
}

export const GROUP_LABELS = { schedule: 'Schedule', risk: 'Risk', cost: 'Cost', activity: 'Activity' }

export const card = 'rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900'
export const muted = 'text-gray-500 dark:text-gray-400'
export const primaryBtn = 'inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed'
export const secondaryBtn = 'inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-100 text-sm hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50 disabled:cursor-not-allowed'
