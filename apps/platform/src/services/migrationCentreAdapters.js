/**
 * v1361 — Platform adapter wiring for Migration Centre.
 */
import { registerDefaultAdapters } from '@nidus/shared/bulkImport'
import { createRisk, updateRisk } from './riskService'
import { createIssue } from './issueService'
import { createProjectContact, getProjectContacts } from './projectContactsService'
import { saveStakeholder, getStakeholders } from './stakeholderService'
import { platformDb } from '@nidus/supabase'

let registered = false

async function findByNaturalKey(table, projectId, column, value) {
  if (!value || !projectId) return null
  const { data } = await platformDb
    .from(table)
    .select('id, display_id')
    .eq('project_id', projectId)
    .eq(column, value)
    .eq('is_deleted', false)
    .maybeSingle()
  return data ? { id: data.id, displayId: data.display_id } : null
}

export function ensurePlatformMigrationAdapters() {
  if (registered) return
  registered = true
  registerDefaultAdapters({
    canCreate: async () => true,
    canUpdate: async () => true,
    createContact: async (row, ctx) => {
      const res = await createProjectContact({ ...row, project_id: ctx.projectId }, ctx.userId)
      return res?.success === false ? res : { success: true, data: res?.data || res }
    },
    findContact: async (row, ctx) => {
      if (!row.email || !ctx.projectId) return null
      const list = await getProjectContacts(ctx.projectId)
      const hit = (list?.data || list || []).find((c) => String(c.email || '').toLowerCase() === String(row.email).toLowerCase())
      return hit ? { id: hit.id, displayId: hit.display_id || hit.email } : null
    },
    createStakeholder: async (row, ctx) => {
      const res = await saveStakeholder({ ...row, name: row.stakeholder_name || row.name, project_id: ctx.projectId })
      return res?.success === false ? res : { success: true, data: res?.data || res }
    },
    findStakeholder: async (row, ctx) => {
      const list = await getStakeholders({ project_id: ctx.projectId })
      const name = row.stakeholder_name || row.name
      const hit = (list?.data || list || []).find((s) => String(s.name || s.stakeholder_name || '').toLowerCase() === String(name || '').toLowerCase())
      return hit ? { id: hit.id, displayId: hit.display_id || hit.name } : null
    },
    createGovernanceMember: async (row, ctx) => {
      const { data, error } = await platformDb.from('project_governance_members').insert({
        project_id: ctx.projectId,
        full_name: row.full_name,
        email: row.email,
        role: row.role,
        organisation: row.organisation,
        phone: row.phone,
        notes: row.notes,
      }).select('*').single()
      if (error) return { success: false, error: error.message }
      return { success: true, data }
    },
    findGovernanceMember: async (row, ctx) => findByNaturalKey('project_governance_members', ctx.projectId, 'email', row.email),
    createProject: async (row, ctx) => {
      const { data, error } = await platformDb.from('projects').insert({
        project_code: row.project_code,
        project_name: row.project_name,
        description: row.description,
        status: row.status || 'planning',
        account_id: ctx.accountId,
        planned_start_date: row.start_date || null,
        planned_end_date: row.end_date || null,
      }).select('*').single()
      if (error) return { success: false, error: error.message }
      return { success: true, data }
    },
    findProject: async (row) => {
      if (!row.project_code) return null
      const { data } = await platformDb.from('projects').select('id, project_code').eq('project_code', row.project_code).eq('is_deleted', false).maybeSingle()
      return data ? { id: data.id, displayId: data.project_code } : null
    },
    createRisk: async (row, ctx) => createRisk({ ...row, project_id: ctx.projectId }),
    updateRisk: async (id, row) => updateRisk(id, row),
    findRisk: async (row, ctx) => {
      if (!row.risk_identifier) return null
      const { data } = await platformDb.from('risks').select('id, risk_code, display_id').eq('project_id', ctx.projectId).or(`risk_code.eq.${row.risk_identifier},display_id.eq.${row.risk_identifier}`).eq('is_deleted', false).maybeSingle()
      return data ? { id: data.id, displayId: data.display_id || data.risk_code } : null
    },
    createIssue: async (row, ctx) => {
      // ensure register then create
      const { data: reg } = await platformDb.from('issue_registers').select('id').eq('project_id', ctx.projectId).eq('is_deleted', false).maybeSingle()
      let registerId = reg?.id
      if (!registerId) {
        const { data: created } = await platformDb.rpc('create_issue_register_for_project', { p_project_id: ctx.projectId })
        registerId = created?.id || created
        if (!registerId) {
          const again = await platformDb.from('issue_registers').select('id').eq('project_id', ctx.projectId).eq('is_deleted', false).maybeSingle()
          registerId = again.data?.id
        }
      }
      if (!registerId) return { success: false, error: 'Issue register not found' }
      return createIssue(registerId, {
        title: row.issue_title,
        description: row.issue_description,
        priority: row.priority,
        status: row.status,
        issue_code: row.issue_identifier,
        raised_date: row.date_raised,
      })
    },
    findIssue: async (row, ctx) => findByNaturalKey('issues', ctx.projectId, 'issue_code', row.issue_identifier),
    createChange: async (row, ctx) => {
      const { data, error } = await platformDb.from('change_requests').insert({
        project_id: ctx.projectId,
        title: row.change_title,
        description: row.change_description,
        priority: row.priority,
        status: row.status || 'draft',
        requested_date: row.requested_date,
        change_code: row.change_identifier,
      }).select('*').single()
      if (error) return { success: false, error: error.message }
      return { success: true, data }
    },
    findChange: async (row, ctx) => findByNaturalKey('change_requests', ctx.projectId, 'change_code', row.change_identifier),
    createAssumption: async (row, ctx) => {
      const { data, error } = await platformDb.from('assumptions').insert({
        project_id: ctx.projectId,
        title: row.assumption_title,
        description: row.assumption_description,
        status: row.status,
        assumption_code: row.assumption_identifier,
        logged_date: row.date_logged,
      }).select('*').single()
      if (error) return { success: false, error: error.message }
      return { success: true, data }
    },
    findAssumption: async (row, ctx) => findByNaturalKey('assumptions', ctx.projectId, 'assumption_code', row.assumption_identifier),
    createConstraint: async (row, ctx) => {
      const { data, error } = await platformDb.from('constraints').insert({
        project_id: ctx.projectId,
        title: row.constraint_title,
        description: row.constraint_description,
        status: row.status,
        constraint_code: row.constraint_identifier,
        logged_date: row.date_logged,
      }).select('*').single()
      if (error) return { success: false, error: error.message }
      return { success: true, data }
    },
    findConstraint: async (row, ctx) => findByNaturalKey('constraints', ctx.projectId, 'constraint_code', row.constraint_identifier),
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
      if (!row.task_key) return null
      const { data } = await platformDb.from('tasks').select('id, task_key').eq('project_id', ctx.projectId).eq('task_key', row.task_key).maybeSingle()
      return data ? { id: data.id, displayId: data.task_key } : null
    },
    createDocument: async (row, ctx) => {
      const { data, error } = await platformDb.from('project_documents').insert({
        project_id: ctx.projectId,
        title: row.title,
        document_key: row.document_key,
        category: row.category,
        notes: row.notes,
      }).select('*').single()
      if (error) {
        // Fallback: store as attachment metadata row if project_documents missing
        return { success: false, error: error.message }
      }
      return { success: true, data }
    },
    findDocument: async (row, ctx) => findByNaturalKey('project_documents', ctx.projectId, 'document_key', row.document_key),
    applyStructuredDoc: async ({ entityKey, fields, ctx }) => {
      const table =
        entityKey === 'mandate' ? 'project_mandates'
          : entityKey === 'business_case' ? 'business_cases'
            : 'project_briefs'
      const payload = { ...fields, project_id: ctx.projectId }
      const { data, error } = await platformDb.from(table).insert(payload).select('*').single()
      if (error) return { success: false, error: error.message }
      if (ctx.sourceFile && data?.id) {
        try {
          const path = `${ctx.accountId || 'org'}/${ctx.projectId}/${entityKey}/${data.id}/${ctx.sourceFile.name}`
          await platformDb.storage.from('import-uploads').upload(path, ctx.sourceFile, { upsert: true })
        } catch {
          /* attachment best-effort */
        }
      }
      return { success: true, data }
    },
  })
}
