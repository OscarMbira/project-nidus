/**
 * v1372 — shared bits of the donor and grant reporting pages (theme-aware, rule 28.1). Styles, back button, chips and
 * regional dates are the portal / field capture ones so module pages look the same.
 */
import { reportStatus, periodStatus, STATUS_TONES } from '@nidus/shared/donorReporting/donorService.js'
import { Chip, muted, panel } from '../portalEvidence/common.jsx'

export { MODULE_CODE } from '@nidus/shared/donorReporting/donorService.js'
export {
  BackButton, Chip, ErrorLine, PageTitle, dangerBtn, inputClass, muted, panel, primaryBtn, secondaryBtn, smallBtn,
  useDates, datesFor, useHelpSchema, fileSize,
} from '../portalEvidence/common.jsx'

export function ModuleOff() {
  return (
    <div className={`${panel} p-6 text-sm text-gray-700 dark:text-gray-300`}>
      Donor and grant reporting is not switched on for your organisation. Ask your account owner about adding it to
      your plan.
    </div>
  )
}

export function ReportStatusChip({ report }) {
  const s = reportStatus(report)
  return <Chip tone={STATUS_TONES[s.key] || 'grey'}>{s.label}</Chip>
}

export function PeriodStatusChip({ row }) {
  const s = periodStatus(row)
  return <Chip tone={STATUS_TONES[s.key] || 'grey'}>{s.label}</Chip>
}

/** A labelled read-only value in a two-column grid. */
export function Fact({ label, children }) {
  return (
    <div>
      <dt className={`text-xs ${muted}`}>{label}</dt>
      <dd className="text-sm text-gray-900 dark:text-gray-100 break-words">{children ?? '—'}</dd>
    </div>
  )
}

export function Section({ title, children, actions = null }) {
  return (
    <section className={`${panel} p-4 space-y-3`} aria-label={title}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-gray-900 dark:text-white">{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  )
}

/** A small table with header row (theme-aware); rows are arrays of cells. */
export function MiniTable({ headers, rows, empty = 'Nothing yet.', numeric = [] }) {
  if (!rows?.length) return <p className={`text-sm ${muted}`}>{empty}</p>
  return (
    <div className="overflow-x-auto">
      <table className="min-w-full text-sm">
        <thead>
          <tr className="border-b border-gray-200 dark:border-gray-700">
            {headers.map((h, i) => (
              <th key={h} scope="col" className={`px-2 py-1.5 font-medium text-gray-600 dark:text-gray-300 ${numeric.includes(i) ? 'text-right' : 'text-left'}`}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, ri) => (
            <tr key={ri} className="border-b border-gray-100 dark:border-gray-800 last:border-0 align-top">
              {r.map((c, ci) => (
                <td key={ci} className={`px-2 py-1.5 text-gray-900 dark:text-gray-100 ${numeric.includes(ci) ? 'text-right tabular-nums' : ''}`}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
