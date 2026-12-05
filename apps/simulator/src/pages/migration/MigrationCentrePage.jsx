/**
 * Simulator Migration Centre — v1361 (parity with Platform)
 */
import { useCallback, useEffect, useState } from 'react'
import { simDb } from '@nidus/supabase'
import { usePlatformProjectId } from '@nidus/shared/hooks/usePlatformProjectId.js'
import MigrationCentrePage from '@nidus/ui/migration/MigrationCentrePage.jsx'
import { ensureSimulatorMigrationAdapters } from '../../services/migrationCentreAdapters'

export default function SimulatorMigrationCentrePage() {
  const { projectId } = usePlatformProjectId()
  const [accountId, setAccountId] = useState(null)

  useEffect(() => {
    ensureSimulatorMigrationAdapters()
  }, [])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      if (!projectId) return
      const { data } = await simDb.from('projects').select('account_id').eq('id', projectId).maybeSingle()
      if (!cancelled) setAccountId(data?.account_id || null)
    })()
    return () => { cancelled = true }
  }, [projectId])

  const canOpenEntity = useCallback(async () => true, [])

  return (
    <MigrationCentrePage
      app="simulator"
      basePath="/simulator/practice-projects/migration-centre"
      db={simDb}
      accountId={accountId}
      projectId={projectId}
      ensureAdapters={ensureSimulatorMigrationAdapters}
      canOpenEntity={canOpenEntity}
      onScheduleExchangePath="/simulator/practice-projects/schedule/exchange"
    />
  )
}
