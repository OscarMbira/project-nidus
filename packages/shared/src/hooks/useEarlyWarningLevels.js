/**
 * v1365 — early-warning levels for several projects at once (badge on dashboards and project lists).
 *
 *   const { levels } = useEarlyWarningLevels(projectIds)   // { [projectId]: 'at_risk' | 'watch' | 'on_track' }
 *
 * One server call for the whole list (rule 66). Nothing is fetched when the Early Warning module is off
 * (D6), so pages without the module show no badge. Fails quietly: a badge is never worth an error banner.
 */
import { useEffect, useMemo, useState } from 'react'
import { useAppConfig } from '../context/AppConfigContext.jsx'
import { useModuleAccess } from './useModuleAccess.js'
import { getLevels } from '../services/earlyWarningService.js'

const NONE = {}

export function useEarlyWarningLevels(projectIds = []) {
  const { db } = useAppConfig()
  const { available } = useModuleAccess('early_warning')
  const key = useMemo(() => [...new Set((projectIds || []).filter(Boolean))].sort().join(','), [projectIds])
  // Results are kept with the list they belong to, so a stale answer is never shown for a new list.
  const [result, setResult] = useState({ key: '', levels: NONE })
  const active = Boolean(available && key && db)

  useEffect(() => {
    if (!active) return undefined
    let cancelled = false
    getLevels(db, key.split(','))
      .then((rows) => {
        if (!cancelled) setResult({ key, levels: Object.fromEntries((rows || []).map((r) => [r.project_id, r.level])) })
      })
      .catch(() => { if (!cancelled) setResult({ key, levels: NONE }) })
    return () => { cancelled = true }
  }, [db, active, key])

  return { available, levels: active && result.key === key ? result.levels : NONE }
}

export default useEarlyWarningLevels
