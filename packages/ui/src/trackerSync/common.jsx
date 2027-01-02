/**
 * v1375 — shared bits of the Tracker sync pages (theme-aware, rule 28.1). Styles and chips are the module ones
 * (portal / accounting pages) so the pages look the same.
 */
import { useEffect, useState } from 'react'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import * as api from '@nidus/shared/trackerSync/trackerSyncService.js'
import { useRegionalFormatSettings } from '@nidus/shared/hooks/useRegionalFormatSettings'
import { formatRegionalDate } from '@nidus/shared/utils/formatRegionalSettings'
import { formatRegionalDateTime } from '@nidus/shared/utils/registerDateTime.js'
import { Chip, panel } from '../portalEvidence/common.jsx'

export {
  BackButton, Chip, ErrorLine, PageTitle, dangerBtn, inputClass, muted, panel, primaryBtn, secondaryBtn, smallBtn,
  useHelpSchema,
} from '../portalEvidence/common.jsx'
export { TabBar } from '../simTraining/common.jsx'

export function ModuleOff() {
  return (
    <div className={`${panel} p-6 text-sm text-gray-700 dark:text-gray-300`}>
      Tracker sync is not switched on for your organisation. Ask your account owner about adding it to your plan.
    </div>
  )
}

export function NotAllowed() {
  return (
    <div className={`${panel} p-6 text-sm text-gray-700 dark:text-gray-300`}>
      Only the account owner or a PMO admin can manage tracker connections. Project managers link their projects on
      the project's Tracker sync page once a connection exists.
    </div>
  )
}

export const ConnectionChip = ({ status }) => (
  <Chip tone={api.CONNECTION_TONES[status] || 'grey'}>{api.CONNECTION_STATUS[status] || status || '—'}</Chip>
)

export function LinkChip({ link }) {
  const l = api.linkLabel(link)
  return l ? <Chip tone={l.tone}>{l.label}</Chip> : null
}

/**
 * Loads one server answer and tracks loading / closed reasons / error. `fetcher(db)` returns the answer.
 * `reason` is 'module_off', 'not_allowed' or 'not_allowed_project' when the page is closed to this person.
 */
export function useTrackerLoad(fetcher, deps = [], enabled = true) {
  const { db } = useAppConfig()
  const [state, setState] = useState({ data: null, error: '', reason: '', loading: true })
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (!enabled) return undefined
    let cancelled = false
    Promise.resolve()
      .then(() => fetcher(db))
      .then((data) => { if (!cancelled) setState({ data, error: '', reason: '', loading: false }) })
      .catch((e) => {
        if (cancelled) return
        const closed = ['module_off', 'not_allowed'].includes(e.reason)
        setState({ data: null, error: closed ? '' : e.message, reason: e.reason || '', loading: false })
      })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, tick, enabled, ...deps])
  return { ...state, reload: () => setTick((n) => n + 1) }
}

/** Regional date and date-time formatters for the current organisation / project (rule 68). */
export function useWhen() {
  const settings = useRegionalFormatSettings()
  return {
    date: (v) => (v ? formatRegionalDate(v, settings) || '—' : '—'),
    when: (v) => (v ? formatRegionalDateTime(v, settings) || '—' : '—'),
  }
}
