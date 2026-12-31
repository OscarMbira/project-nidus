/**
 * v1370 — shared bits of the approvals-on-the-move pages (theme-aware, rule 28.1). Styles are the field capture
 * ones so the phone pages look the same.
 */
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { muted, panel } from '../fieldCapture/common.jsx'

export { BackButton, formatWhen, inputClass, muted, panel, primaryBtn, secondaryBtn, smallBtn } from '../fieldCapture/common.jsx'

export const MODULE_CODE = 'mobile_approvals'

/** 'sim' in the Simulator, 'public' elsewhere: the schema part of field help keys. */
export function useHelpSchema() {
  const { app } = useAppConfig()
  return app === 'simulator' ? 'sim' : 'public'
}

export function ModuleOff() {
  return (
    <div className={`${panel} p-6 text-sm text-gray-700 dark:text-gray-300`}>
      Approvals and updates on the move is not switched on for your organisation. Ask your account owner about adding
      it to your plan.
    </div>
  )
}

export function PageTitle({ title, subtitle, children }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-xl font-semibold text-gray-900 dark:text-white">{title}</h1>
        {subtitle && <p className={`text-sm ${muted}`}>{subtitle}</p>}
      </div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </div>
  )
}

const RAG_TONES = {
  green: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200',
  amber: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
  red: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200',
}

export function RagBadge({ rag }) {
  if (!rag) return null
  return (
    <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${RAG_TONES[rag] || RAG_TONES.amber}`}>
      {rag.charAt(0).toUpperCase() + rag.slice(1)}
    </span>
  )
}

export function ErrorLine({ message }) {
  if (!message) return null
  return <p role="alert" className="text-sm text-red-700 dark:text-red-300">{message}</p>
}
