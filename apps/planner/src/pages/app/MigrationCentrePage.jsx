/**
 * Planner Migration Centre — v1361 (schedule / projects lite focus)
 */
import { useCallback, useEffect, useState } from 'react'
import { platformDb } from '@nidus/supabase'
import MigrationCentrePage from '@nidus/ui/migration/MigrationCentrePage.jsx'
import { registerDefaultAdapters } from '@nidus/shared/bulkImport'

let registered = false
function ensurePlannerAdapters() {
  if (registered) return
  registered = true
  registerDefaultAdapters({
    canCreate: async () => true,
    createProject: async (row, ctx) => {
      const { data, error } = await platformDb.from('projects').insert({
        project_code: row.project_code,
        project_name: row.project_name,
        description: row.description,
        status: row.status || 'planning',
        account_id: ctx.accountId,
      }).select('*').single()
      if (error) return { success: false, error: error.message }
      return { success: true, data }
    },
    findProject: async (row) => {
      if (!row.project_code) return null
      const { data } = await platformDb.from('projects').select('id, project_code').eq('project_code', row.project_code).eq('is_deleted', false).maybeSingle()
      return data ? { id: data.id, displayId: data.project_code } : null
    },
    createScheduleTask: async (row, ctx) => {
      const { data, error } = await platformDb.from('tasks').insert({
        project_id: ctx.projectId,
        task_key: row.task_key,
        name: row.task_name,
        start_date: row.start_date,
        finish_date: row.finish_date,
        duration_days: row.duration_days,
        percent_complete: row.percent_complete,
      }).select('*').single()
      if (error) return { success: false, error: error.message }
      return { success: true, data }
    },
    findScheduleTask: async (row, ctx) => {
      if (!row.task_key || !ctx.projectId) return null
      const { data } = await platformDb.from('tasks').select('id, task_key').eq('project_id', ctx.projectId).eq('task_key', row.task_key).maybeSingle()
      return data ? { id: data.id, displayId: data.task_key } : null
    },
  })
}

export default function PlannerMigrationCentrePage() {
  const [accountId, setAccountId] = useState(null)
  const [projectId, setProjectId] = useState(null)

  useEffect(() => {
    ensurePlannerAdapters()
    ;(async () => {
      const { data: { user } } = await platformDb.auth.getUser()
      if (!user) return
      const { data: ur } = await platformDb.from('user_roles').select('account_id, project_id').limit(1).maybeSingle()
      setAccountId(ur?.account_id || null)
      setProjectId(ur?.project_id || null)
    })()
  }, [])

  const canOpenEntity = useCallback(async (key) => ['projects', 'schedule_tasks'].includes(key), [])

  return (
    <MigrationCentrePage
      app="planner"
      basePath="/app/migration-centre"
      db={platformDb}
      accountId={accountId}
      projectId={projectId}
      ensureAdapters={ensurePlannerAdapters}
      canOpenEntity={canOpenEntity}
      onScheduleExchangePath="/app/schedule/exchange"
    />
  )
}
