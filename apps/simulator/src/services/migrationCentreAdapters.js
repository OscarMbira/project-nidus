/**
 * v1361 — Simulator adapter wiring (mirrors Platform; uses sim schema via simDb).
 */
import { registerDefaultAdapters } from '@nidus/shared/bulkImport'
import { simDb } from '@nidus/supabase'

let registered = false

async function findByNaturalKey(table, projectId, column, value) {
  if (!value || !projectId) return null
  const { data } = await simDb
    .from(table)
    .select('id, display_id')
    .eq('project_id', projectId)
    .eq(column, value)
    .eq('is_deleted', false)
    .maybeSingle()
  return data ? { id: data.id, displayId: data.display_id } : null
}

export function ensureSimulatorMigrationAdapters() {
  if (registered) return
  registered = true
  registerDefaultAdapters({
    canCreate: async () => true,
    canUpdate: async () => true,
    createContact: async (row, ctx) => {
      const { data, error } = await simDb.from('project_contacts').insert({ ...row, project_id: ctx.projectId }).select('*').single()
      if (error) return { success: false, error: error.message }
      return { success: true, data }
    },
    findContact: async (row, ctx) => findByNaturalKey('project_contacts', ctx.projectId, 'email', row.email),
    createStakeholder: async (row, ctx) => {
      const { data, error } = await simDb.from('stakeholders').insert({
        project_id: ctx.projectId,
        name: row.stakeholder_name || row.name,
        organisation: row.organisation,
        role: row.role,
        email: row.email,
        phone: row.phone,
        notes: row.notes,
      }).select('*').single()
      if (error) return { success: false, error: error.message }
      return { success: true, data }
    },
    findStakeholder: async (row, ctx) => {
      if (!row.stakeholder_name) return null
      const { data } = await simDb.from('stakeholders').select('id, display_id, name').eq('project_id', ctx.projectId).ilike('name', row.stakeholder_name).eq('is_deleted', false).maybeSingle()
      return data ? { id: data.id, displayId: data.display_id || data.name } : null
    },
    createGovernanceMember: async (row, ctx) => {
      const { data, error } = await simDb.from('project_governance_members').insert({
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
      const { data, error } = await simDb.from('projects').insert({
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
      const { data } = await simDb.from('projects').select('id, project_code').eq('project_code', row.project_code).eq('is_deleted', false).maybeSingle()
      return data ? { id: data.id, displayId: data.project_code } : null
    },
    createRisk: async (row, ctx) => {
      const { data, error } = await simDb.from('risks').insert({
        project_id: ctx.projectId,
        risk_title: row.risk_title,
        risk_description: row.risk_description,
        risk_code: row.risk_identifier,
        risk_category: row.risk_category,
        risk_type: row.risk_type || 'threat',
        probability: row.probability || 3,
        impact: row.impact || 3,
        response_strategy: row.response_strategy,
      }).select('*').single()
      if (error) return { success: false, error: error.message }
      return { success: true, data }
    },
    findRisk: async (row, ctx) => findByNaturalKey('risks', ctx.projectId, 'risk_code', row.risk_identifier),
    createIssue: async (row, ctx) => {
      const { data, error } = await simDb.from('issues').insert({
        project_id: ctx.projectId,
        title: row.issue_title,
        description: row.issue_description,
        issue_code: row.issue_identifier,
        priority: row.priority,
        status: row.status,
      }).select('*').single()
      if (error) return { success: false, error: error.message }
      return { success: true, data }
    },
    findIssue: async (row, ctx) => findByNaturalKey('issues', ctx.projectId, 'issue_code', row.issue_identifier),
    createChange: async (row, ctx) => {
      const { data, error } = await simDb.from('change_requests').insert({
        project_id: ctx.projectId,
        title: row.change_title,
        description: row.change_description,
        change_code: row.change_identifier,
        priority: row.priority,
        status: row.status || 'draft',
      }).select('*').single()
      if (error) return { success: false, error: error.message }
      return { success: true, data }
    },
    findChange: async (row, ctx) => findByNaturalKey('change_requests', ctx.projectId, 'change_code', row.change_identifier),
    createAssumption: async (row, ctx) => {
      const { data, error } = await simDb.from('assumptions').insert({
        project_id: ctx.projectId,
        title: row.assumption_title,
        description: row.assumption_description,
        assumption_code: row.assumption_identifier,
        status: row.status,
      }).select('*').single()
      if (error) return { success: false, error: error.message }
      return { success: true, data }
    },
    findAssumption: async (row, ctx) => findByNaturalKey('assumptions', ctx.projectId, 'assumption_code', row.assumption_identifier),
    createConstraint: async (row, ctx) => {
      const { data, error } = await simDb.from('constraints').insert({
        project_id: ctx.projectId,
        title: row.constraint_title,
        description: row.constraint_description,
        constraint_code: row.constraint_identifier,
        status: row.status,
      }).select('*').single()
      if (error) return { success: false, error: error.message }
      return { success: true, data }
    },
    findConstraint: async (row, ctx) => findByNaturalKey('constraints', ctx.projectId, 'constraint_code', row.constraint_identifier),
    createScheduleTask: async (row, ctx) => {
      const { data, error } = await simDb.from('tasks').insert({
        project_id: ctx.projectId,
        task_key: row.task_key,
        name: row.task_name,
        start_date: row.start_date,
        finish_date: row.finish_date,
      }).select('*').single()
      if (error) return { success: false, error: error.message }
      return { success: true, data }
    },
    findScheduleTask: async (row, ctx) => {
      if (!row.task_key) return null
      const { data } = await simDb.from('tasks').select('id, task_key').eq('project_id', ctx.projectId).eq('task_key', row.task_key).maybeSingle()
      return data ? { id: data.id, displayId: data.task_key } : null
    },
    createDocument: async (row, ctx) => {
      const { data, error } = await simDb.from('project_documents').insert({
        project_id: ctx.projectId,
        title: row.title,
        document_key: row.document_key,
        category: row.category,
        notes: row.notes,
      }).select('*').single()
      if (error) return { success: false, error: error.message }
      return { success: true, data }
    },
    findDocument: async (row, ctx) => findByNaturalKey('project_documents', ctx.projectId, 'document_key', row.document_key),
    applyStructuredDoc: async ({ entityKey, fields, ctx }) => {
      const table =
        entityKey === 'mandate' ? 'project_mandates'
          : entityKey === 'business_case' ? 'business_cases'
            : 'project_briefs'
      const { data, error } = await simDb.from(table).insert({ ...fields, project_id: ctx.projectId }).select('*').single()
      if (error) return { success: false, error: error.message }
      return { success: true, data }
    },
  })
}
