/**
 * v1371 — shared bits of the client and donor portal pages (theme-aware, rule 28.1). Styles are the field capture
 * ones so the module pages look the same.
 */
import { useMemo } from 'react'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { useRegionalFormatSettings } from '@nidus/shared/hooks/useRegionalFormatSettings'
import { formatRegionalDate } from '@nidus/shared/utils/formatRegionalSettings'
import { formatRegionalDateTime } from '@nidus/shared/utils/registerDateTime'
import { signoffLabel } from '@nidus/shared/portalEvidence/portalService.js'
import { muted, panel } from '../fieldCapture/common.jsx'

export { BackButton, formatWhen, inputClass, muted, panel, primaryBtn, secondaryBtn, smallBtn } from '../fieldCapture/common.jsx'

export const MODULE_CODE = 'portal_evidence'
export const dangerBtn =
  'inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-red-600 text-white text-sm font-medium hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed'

/** 'sim' in the Simulator, 'public' elsewhere: the schema part of field help keys. */
export function useHelpSchema() {
  const { app } = useAppConfig()
  return app === 'simulator' ? 'sim' : 'public'
}

export function ModuleOff() {
  return (
    <div className={`${panel} p-6 text-sm text-gray-700 dark:text-gray-300`}>
      The client and donor portal with evidence is not switched on for your organisation. Ask your account owner about
      adding it to your plan. The portal set-up below still works without evidence, sign-off and reports.
    </div>
  )
}

export function PageTitle({ title, subtitle, children }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold text-gray-900 dark:text-white break-words">{title}</h1>
        {subtitle && <p className={`text-sm ${muted}`}>{subtitle}</p>}
      </div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </div>
  )
}

export function ErrorLine({ message }) {
  if (!message) return null
  return <p role="alert" className="text-sm text-red-700 dark:text-red-300">{message}</p>
}

const TONES = {
  green: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200',
  amber: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
  red: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200',
  blue: 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200',
  grey: 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-200',
}

export function Chip({ tone = 'grey', children }) {
  return <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${TONES[tone] || TONES.grey}`}>{children}</span>
}

const SIGNOFF_TONES = { accepted: 'green', rejected: 'red', waiting: 'amber', withdrawn: 'grey' }

export function SignoffBadge({ signoff, wording }) {
  if (!signoff) return null
  return <Chip tone={SIGNOFF_TONES[signoff.status] || 'grey'}>{signoffLabel(signoff, wording)}</Chip>
}

const MILESTONE_TONES = { achieved: 'green', at_risk: 'amber', missed: 'red', slipped: 'amber', planned: 'blue' }

export function milestoneStatusLabel(status) {
  if (!status) return ''
  return status === 'at_risk' ? 'At risk' : status.charAt(0).toUpperCase() + status.slice(1)
}

export function MilestoneStatus({ status }) {
  if (!status) return null
  return <Chip tone={MILESTONE_TONES[status] || 'grey'}>{milestoneStatusLabel(status)}</Chip>
}

export function EvidenceStatus({ status }) {
  return <Chip tone={status === 'published' ? 'green' : 'grey'}>{status === 'published' ? 'Published' : 'Draft'}</Chip>
}

/** "1.2 MB" style size. */
export function fileSize(bytes) {
  const n = Number(bytes)
  if (!Number.isFinite(n) || n <= 0) return ''
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`
  return `${(n / (1024 * 1024)).toFixed(1)} MB`
}

export const SOURCE_LABELS = { upload: 'Uploaded', field_capture: 'Field photo', register_attachment: 'Register attachment' }

/** Calendar date YYYY-MM-DD n days from today (local). */
export function daysFromToday(n) {
  const d = new Date()
  d.setDate(d.getDate() + Number(n || 0))
  const pad = (v) => String(v).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** Date and date-time text in a Regional & Format pack (rule 68): the team's resolved pack, or a portal's own. */
export function datesFor(settings) {
  return {
    // A plain YYYY-MM-DD is a calendar date: read at midday UTC so no time zone moves it to another day.
    date: (v) => (v ? formatRegionalDate(/^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? `${v}T12:00:00Z` : v, settings) : '—'),
    when: (v) => (v ? formatRegionalDateTime(v, settings) : '—'),
  }
}

export function useDates(projectId) {
  const settings = useRegionalFormatSettings(projectId || null)
  return useMemo(() => datesFor(settings), [settings])
}

/** The last day a guest can sign in: expires_at is the start of the day after the chosen end date (UTC). */
export function accessEndDate(expiresAt) {
  if (!expiresAt) return ''
  const t = new Date(expiresAt).getTime()
  return Number.isNaN(t) ? '' : new Date(t - 1).toISOString().slice(0, 10)
}
