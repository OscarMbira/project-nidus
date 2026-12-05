/**
 * Platform Migration Centre — v1361
 */
import { useCallback, useEffect, useState } from 'react'
import { platformDb } from '@nidus/supabase'
import { usePlatformProjectId } from '@nidus/shared/hooks/usePlatformProjectId.js'
import MigrationCentrePage from '@nidus/ui/migration/MigrationCentrePage.jsx'
import { ensurePlatformMigrationAdapters } from '../../services/migrationCentreAdapters'

export default function PlatformMigrationCentrePage() {
  const { projectId } = usePlatformProjectId()
  const [accountId, setAccountId] = useState(null)

  useEffect(() => {
    ensurePlatformMigrationAdapters()
  }, [])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      if (!projectId) {
        const { data: { user } } = await platformDb.auth.getUser()
        if (!user) return
        const { data: ur } = await platformDb
          .from('user_roles')
          .select('account_id')
          .eq('auth_user_id', user.id)
          .limit(1)
          .maybeSingle()
        if (!cancelled) setAccountId(ur?.account_id || null)
        return
      }
      const { data } = await platformDb.from('projects').select('account_id').eq('id', projectId).maybeSingle()
      if (!cancelled) setAccountId(data?.account_id || null)
    })()
    return () => { cancelled = true }
  }, [projectId])

  const canOpenEntity = useCallback(async () => true, [])

  return (
    <MigrationCentrePage
      app="platform"
      basePath="/platform/migration-centre"
      db={platformDb}
      accountId={accountId}
      projectId={projectId}
      ensureAdapters={ensurePlatformMigrationAdapters}
      canOpenEntity={canOpenEntity}
      onScheduleExchangePath={projectId ? `/platform/projects/${projectId}/schedule/exchange` : '/platform/schedule/exchange'}
    />
  )
}
