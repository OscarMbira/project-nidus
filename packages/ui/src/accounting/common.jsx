/**
 * v1374 — shared bits of the Accounting export pages (theme-aware, rule 28.1). Styles and chips are the module
 * ones (portal / training pages) so the pages look the same.
 */
import { useEffect, useState } from 'react'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import * as api from '@nidus/shared/accounting/accountingService.js'
import { Chip, panel } from '../portalEvidence/common.jsx'

export {
  BackButton, Chip, ErrorLine, PageTitle, dangerBtn, inputClass, muted, panel, primaryBtn, secondaryBtn, smallBtn,
  useHelpSchema,
} from '../portalEvidence/common.jsx'
export { TabBar } from '../simTraining/common.jsx'

export function ModuleOff() {
  return (
    <div className={`${panel} p-6 text-sm text-gray-700 dark:text-gray-300`}>
      Accounting export is not switched on for your organisation. Ask your account owner about adding it to your plan.
    </div>
  )
}

export function NotAllowed() {
  return (
    <div className={`${panel} p-6 text-sm text-gray-700 dark:text-gray-300`}>
      Only a PMO admin or Finance can manage accounting. Ask one of them to set up the ledger connection.
    </div>
  )
}

export const RecordChip = ({ status }) => <Chip tone={api.RECORD_TONES[status] || 'grey'}>{api.RECORD_STATUS[status] || status || '—'}</Chip>
export const ConnectionChip = ({ status }) => (
  <Chip tone={api.CONNECTION_TONES[status] || 'grey'}>{api.CONNECTION_STATUS[status] || status}</Chip>
)

/**
 * Loads one server answer and tracks loading / module off / not allowed / error. `fetcher(db)` returns the answer.
 * Answers { data, error, reason, loading, reload }; `reason` is 'module_off' or 'not_allowed' when the page is closed.
 */
export function useAccountingLoad(fetcher, deps = []) {
  const { db } = useAppConfig()
  const [state, setState] = useState({ data: null, error: '', reason: '', loading: true })
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let cancelled = false
    Promise.resolve()
      .then(() => fetcher(db))
      .then((data) => { if (!cancelled) setState({ data, error: '', reason: '', loading: false }) })
      .catch((e) => {
        if (cancelled) return
        const closed = ['module_off', 'not_allowed'].includes(e.reason)
        setState({ data: null, error: closed ? '' : e.message, reason: closed ? e.reason : (e.reason || ''), loading: false })
      })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, tick, ...deps])
  return { ...state, reload: () => setTick((n) => n + 1) }
}
