/**
 * v1361 — First-wave entity catalogue (metadata + column dictionaries).
 * Commit/validate implementations register at runtime via registerAdapter().
 */
import { ADAPTER_CHECKLIST_GROUPS } from './adapterContract.js'
import { IMPORT_APPS } from './constants.js'

const ALL_APPS = [IMPORT_APPS.PLATFORM, IMPORT_APPS.SIMULATOR, IMPORT_APPS.PLANNER]
const PS = [IMPORT_APPS.PLATFORM, IMPORT_APPS.SIMULATOR]

const col = (key, opts = {}) => ({
  key,
  label: opts.label || key.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
  required: !!opts.required,
  type: opts.type || 'Text',
  allowed: opts.allowed || [],
  aliases: opts.aliases || [],
  description: opts.description || opts.format_notes || '',
  max_length: opts.max_length,
  sample: opts.sample,
})

/** @type {Record<string, object>} */
export const ENTITY_CATALOG = {
  contacts: {
    entityKey: 'contacts',
    label: 'Contacts',
    description: 'Project contact directory',
    apps: PS,
    checklistGroup: ADAPTER_CHECKLIST_GROUPS.PEOPLE,
    naturalKey: 'email',
    columns: [
      col('contact_name', { required: true, aliases: ['name', 'full_name'], sample: 'Head of Finance' }),
      col('role_title', { aliases: ['role'], sample: 'Analyst' }),
      col('organisation', { aliases: ['organization', 'company', 'org'], sample: 'Example Freight Ltd' }),
      col('contact_type', { type: 'Enum', allowed: ['internal', 'client', 'vendor', 'other'], aliases: ['type'] }),
      col('email', { aliases: ['emails', 'email_address'], sample: 'head.of.finance@company.example' }),
      col('primary_email', {}),
      col('phone', { aliases: ['phones', 'telephone', 'mobile'], sample: '+44 20 7946 0123' }),
      col('primary_phone', {}),
      col('address', { aliases: ['addresses'] }),
      col('primary_address', {}),
      col('notes', { aliases: ['note', 'comments'] }),
    ],
  },
  stakeholders: {
    entityKey: 'stakeholders',
    label: 'Stakeholders',
    description: 'Stakeholder register',
    apps: PS,
    checklistGroup: ADAPTER_CHECKLIST_GROUPS.PEOPLE,
    naturalKey: 'stakeholder_name',
    columns: [
      col('stakeholder_name', { required: true, aliases: ['name'], sample: 'Project Sponsor' }),
      col('organisation', { aliases: ['organization', 'company'], sample: 'Example Roads Authority' }),
      col('role', { aliases: ['role_title', 'title'], sample: 'Sponsor' }),
      col('influence', { aliases: ['influence_level'] }),
      col('interest', { aliases: ['interest_level'] }),
      col('email', { sample: 'sponsor@org.example' }),
      col('phone', { sample: '+44 20 7946 0456' }),
      col('notes', {}),
    ],
  },
  governance_members: {
    entityKey: 'governance_members',
    label: 'Governance members',
    description: 'Steering committee / project board members',
    apps: PS,
    checklistGroup: ADAPTER_CHECKLIST_GROUPS.PEOPLE,
    naturalKey: 'email',
    columns: [
      col('full_name', { required: true, aliases: ['name', 'member_name'], sample: 'Programme Director' }),
      col('email', { required: true, sample: 'programme.director@org.example' }),
      col('role', { aliases: ['governance_role'], sample: 'Chair' }),
      col('organisation', { sample: 'Example Freight Ltd' }),
      col('phone', {}),
      col('notes', {}),
    ],
  },
  projects: {
    entityKey: 'projects',
    label: 'Projects (lite)',
    description: 'Create project shells (code, name, dates)',
    apps: ALL_APPS,
    checklistGroup: ADAPTER_CHECKLIST_GROUPS.PROJECTS,
    naturalKey: 'project_code',
    columns: [
      col('project_code', { required: true, aliases: ['code'], sample: 'PRJ-DEMO-001' }),
      col('project_name', { required: true, aliases: ['name', 'title'], sample: 'Example Network Upgrade' }),
      col('description', { aliases: ['summary'] }),
      col('start_date', { type: 'Date', aliases: ['planned_start'] }),
      col('end_date', { type: 'Date', aliases: ['planned_end'] }),
      col('status', { type: 'Enum', allowed: ['planning', 'active', 'on_hold', 'closed'], aliases: ['project_status'] }),
    ],
  },
  risks: {
    entityKey: 'risks',
    label: 'Risks',
    description: 'RAID — risks',
    apps: PS,
    checklistGroup: ADAPTER_CHECKLIST_GROUPS.RAID,
    naturalKey: 'risk_identifier',
    columns: [
      col('risk_title', { required: true, aliases: ['title', 'name'], sample: 'Vendor delay on core platform' }),
      col('risk_description', { aliases: ['description', 'event_description'], sample: 'Late delivery may slip go-live.' }),
      col('risk_identifier', { aliases: ['risk_code', 'id', 'display_id'], sample: 'RSK-0001' }),
      col('risk_category', { aliases: ['category'] }),
      col('risk_type', { type: 'Enum', allowed: ['threat', 'opportunity'], aliases: ['type'] }),
      col('probability', { type: 'Number', aliases: ['pre_probability'] }),
      col('impact', { type: 'Number', aliases: ['pre_impact'] }),
      col('response_strategy', { aliases: ['response_category', 'response'] }),
      col('date_registered', { type: 'Date', aliases: ['identified_date'] }),
    ],
  },
  issues: {
    entityKey: 'issues',
    label: 'Issues',
    description: 'RAID — issues',
    apps: PS,
    checklistGroup: ADAPTER_CHECKLIST_GROUPS.RAID,
    naturalKey: 'issue_identifier',
    columns: [
      col('issue_title', { required: true, aliases: ['title', 'name'], sample: 'Environment access blocked' }),
      col('issue_description', { aliases: ['description'], sample: 'Test team cannot reach UAT.' }),
      col('issue_identifier', { aliases: ['issue_code', 'id', 'display_id'] }),
      col('priority', { aliases: ['severity'] }),
      col('status', { aliases: ['issue_status'] }),
      col('date_raised', { type: 'Date', aliases: ['raised_date'] }),
    ],
  },
  changes: {
    entityKey: 'changes',
    label: 'Changes',
    description: 'Change log / change requests (lite)',
    apps: PS,
    checklistGroup: ADAPTER_CHECKLIST_GROUPS.RAID,
    naturalKey: 'change_identifier',
    columns: [
      col('change_title', { required: true, aliases: ['title', 'name'], sample: 'Add dual-run reporting' }),
      col('change_description', { aliases: ['description'], sample: 'Finance needs dual-run for one month.' }),
      col('change_identifier', { aliases: ['change_code', 'id', 'display_id', 'log_id'] }),
      col('priority', {}),
      col('status', {}),
      col('requested_date', { type: 'Date', aliases: ['date_requested'] }),
    ],
  },
  assumptions: {
    entityKey: 'assumptions',
    label: 'Assumptions',
    description: 'Assumptions register',
    apps: PS,
    checklistGroup: ADAPTER_CHECKLIST_GROUPS.RAID,
    naturalKey: 'assumption_identifier',
    columns: [
      col('assumption_title', { required: true, aliases: ['title', 'name'], sample: 'Vendor staff available in London' }),
      col('assumption_description', { aliases: ['description'] }),
      col('assumption_identifier', { aliases: ['id', 'display_id'] }),
      col('status', {}),
      col('date_logged', { type: 'Date' }),
    ],
  },
  constraints: {
    entityKey: 'constraints',
    label: 'Constraints',
    description: 'Constraints register',
    apps: PS,
    checklistGroup: ADAPTER_CHECKLIST_GROUPS.RAID,
    naturalKey: 'constraint_identifier',
    columns: [
      col('constraint_title', { required: true, aliases: ['title', 'name'], sample: 'No production change in December' }),
      col('constraint_description', { aliases: ['description'] }),
      col('constraint_identifier', { aliases: ['id', 'display_id'] }),
      col('status', {}),
      col('date_logged', { type: 'Date' }),
    ],
  },
  schedule_tasks: {
    entityKey: 'schedule_tasks',
    label: 'Schedule tasks',
    description: 'Plan / schedule task import (lite columns; full exchange remains available)',
    apps: ALL_APPS,
    checklistGroup: ADAPTER_CHECKLIST_GROUPS.SCHEDULE,
    naturalKey: 'task_key',
    columns: [
      col('task_key', { required: true, aliases: ['wbs', 'id', 'task_id'], sample: '1.1' }),
      col('task_name', { required: true, aliases: ['name', 'title'], sample: 'Confirm vendors' }),
      col('start_date', { type: 'Date', aliases: ['start'] }),
      col('finish_date', { type: 'Date', aliases: ['end', 'end_date', 'finish'] }),
      col('duration_days', { type: 'Number', aliases: ['duration'] }),
      col('percent_complete', { type: 'Number', aliases: ['progress', '%'] }),
      col('parent_task_key', { aliases: ['parent'] }),
    ],
  },
  documents: {
    entityKey: 'documents',
    label: 'Documents & photos',
    description: 'Tabular document index + zip attach by key/filename',
    apps: PS,
    checklistGroup: ADAPTER_CHECKLIST_GROUPS.DOCUMENTS,
    naturalKey: 'document_key',
    columns: [
      col('document_key', { required: true, aliases: ['key', 'id', 'filename'], sample: 'charter-v1' }),
      col('title', { required: true, aliases: ['name', 'document_title'], sample: 'Project Charter draft' }),
      col('category', { aliases: ['type'] }),
      col('notes', {}),
    ],
  },
  charter_brief: {
    entityKey: 'charter_brief',
    label: 'Project Charter / Brief',
    description: 'Fill from Word/PDF/Excel into Charter or Brief fields',
    apps: PS,
    checklistGroup: ADAPTER_CHECKLIST_GROUPS.STRUCTURED_DOCS,
    singleRecord: true,
    naturalKey: 'brief_reference',
    columns: [
      col('brief_reference', { aliases: ['reference', 'document_ref'] }),
      col('background', { aliases: ['context'] }),
      col('project_objectives', { required: true, aliases: ['objectives'] }),
      col('desired_outcomes', { aliases: ['outcomes'] }),
      col('project_scope', { aliases: ['scope', 'in_scope'] }),
      col('scope_exclusions', { aliases: ['out_of_scope', 'exclusions'] }),
      col('constraints', {}),
      col('assumptions', {}),
      col('outline_business_case_summary', { aliases: ['business_case_summary'] }),
    ],
    documentFields: null, // filled same as columns
  },
  mandate: {
    entityKey: 'mandate',
    label: 'Project Mandate',
    description: 'Fill Mandate from an uploaded document',
    apps: PS,
    checklistGroup: ADAPTER_CHECKLIST_GROUPS.STRUCTURED_DOCS,
    singleRecord: true,
    naturalKey: 'mandate_reference',
    columns: [
      col('mandate_reference', { aliases: ['reference'] }),
      col('title', { required: true, aliases: ['mandate_title', 'name'] }),
      col('purpose', { aliases: ['why', 'rationale'] }),
      col('objectives', { aliases: ['project_objectives'] }),
      col('scope', {}),
      col('constraints', {}),
      col('assumptions', {}),
      col('authority', { aliases: ['authorisation', 'authorization'] }),
    ],
  },
  business_case: {
    entityKey: 'business_case',
    label: 'Business Case',
    description: 'Fill Business Case from an uploaded document',
    apps: PS,
    checklistGroup: ADAPTER_CHECKLIST_GROUPS.STRUCTURED_DOCS,
    singleRecord: true,
    naturalKey: 'business_case_reference',
    columns: [
      col('business_case_reference', { aliases: ['reference'] }),
      col('title', { required: true, aliases: ['name'] }),
      col('executive_summary', { aliases: ['summary'] }),
      col('reasons', { aliases: ['strategic_reasons'] }),
      col('options', { aliases: ['business_options'] }),
      col('expected_benefits', { aliases: ['benefits'] }),
      col('risks', {}),
      col('costs', { aliases: ['cost_summary'] }),
      col('timescales', { aliases: ['timeline'] }),
    ],
  },
}

for (const e of Object.values(ENTITY_CATALOG)) {
  if (e.singleRecord && !e.documentFields) e.documentFields = e.columns
}

const adapters = new Map()

export function registerAdapter(adapter) {
  if (!adapter?.entityKey) throw new Error('Adapter requires entityKey')
  const meta = ENTITY_CATALOG[adapter.entityKey] || {}
  adapters.set(adapter.entityKey, { ...meta, ...adapter, columns: adapter.columns || meta.columns })
  return adapters.get(adapter.entityKey)
}

export function getAdapter(entityKey) {
  return adapters.get(entityKey) || null
}

export function listAdapters({ app } = {}) {
  const all = [...adapters.values()]
  if (!app) return all
  return all.filter((a) => (a.apps || []).includes(app))
}

export function listCatalog({ app } = {}) {
  const rows = Object.values(ENTITY_CATALOG)
  if (!app) return rows
  return rows.filter((e) => (e.apps || []).includes(app))
}

export function checklistForApp(app) {
  const groups = [
    { id: ADAPTER_CHECKLIST_GROUPS.PEOPLE, label: 'People' },
    { id: ADAPTER_CHECKLIST_GROUPS.PROJECTS, label: 'Projects' },
    { id: ADAPTER_CHECKLIST_GROUPS.RAID, label: 'RAID' },
    { id: ADAPTER_CHECKLIST_GROUPS.SCHEDULE, label: 'Schedule' },
    { id: ADAPTER_CHECKLIST_GROUPS.DOCUMENTS, label: 'Documents' },
    { id: ADAPTER_CHECKLIST_GROUPS.STRUCTURED_DOCS, label: 'Structured documents' },
  ]
  return groups
    .map((g) => ({
      ...g,
      entities: listCatalog({ app }).filter((e) => e.checklistGroup === g.id),
    }))
    .filter((g) => g.entities.length > 0)
}
