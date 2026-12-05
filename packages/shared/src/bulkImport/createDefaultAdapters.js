/**
 * v1361 — Build first-wave adapters from injected app services (Platform / Simulator / Planner).
 * services: { canCreate(entityKey, ctx), create*(...), update*(...), find*(...), attachDocument?(...) }
 */
import { baseValidateRow } from './engine.js'
import { ENTITY_CATALOG, listAdapters, registerAdapter } from './entityCatalog.js'
import { DUPLICATE_MODES } from './constants.js'
import { matchZipFile } from './zipMatch.js'

function requireTitle(row, keys) {
  for (const k of keys) {
    if (row[k] != null && String(row[k]).trim()) return String(row[k]).trim()
  }
  return ''
}

function makeValidate(columns, requiredKeys = []) {
  return (row) => {
    const errors = baseValidateRow(row, columns)
    for (const k of requiredKeys) {
      if (!requireTitle(row, [k])) errors.push(`${k} is required`)
    }
    return {
      status: errors.length ? 'fail' : 'pass',
      errors,
      normalized: { ...row },
    }
  }
}

/**
 * @param {object} services
 */
export function registerDefaultAdapters(services = {}) {
  const {
    canCreate = async () => true,
    canUpdate = async () => true,
    createContact,
    updateContact,
    findContact,
    createStakeholder,
    updateStakeholder,
    findStakeholder,
    createGovernanceMember,
    updateGovernanceMember,
    findGovernanceMember,
    createProject,
    updateProject,
    findProject,
    createRisk,
    updateRisk,
    findRisk,
    createIssue,
    updateIssue,
    findIssue,
    createChange,
    updateChange,
    findChange,
    createAssumption,
    updateAssumption,
    findAssumption,
    createConstraint,
    updateConstraint,
    findConstraint,
    createScheduleTask,
    updateScheduleTask,
    findScheduleTask,
    createDocument,
    updateDocument,
    findDocument,
    attachFilesToRecord,
    applyStructuredDoc, // ({ entityKey, fields, file, ctx }) => saved record
  } = services

  const commitFactory = (createFn, updateFn, label) => async (row, ctx) => {
    if (ctx.action === 'update' && ctx.existingId && updateFn) {
      const res = await updateFn(ctx.existingId, row, ctx)
      if (res?.error || res?.success === false) {
        return { status: 'fail', error: res.error || `Failed to update ${label}` }
      }
      return {
        status: 'updated',
        recordId: res.data?.id || ctx.existingId,
        displayId: res.data?.display_id || res.data?.displayId || res.displayId,
      }
    }
    if (!createFn) return { status: 'fail', error: `${label} create is not wired in this app` }
    const res = await createFn(row, ctx)
    if (res?.error || res?.success === false) {
      return { status: 'fail', error: res.error || `Failed to create ${label}` }
    }
    return {
      status: 'inserted',
      recordId: res.data?.id || res.id,
      displayId: res.data?.display_id || res.data?.displayId || res.displayId,
    }
  }

  const defs = [
    ['contacts', createContact, updateContact, findContact, ['contact_name']],
    ['stakeholders', createStakeholder, updateStakeholder, findStakeholder, ['stakeholder_name']],
    ['governance_members', createGovernanceMember, updateGovernanceMember, findGovernanceMember, ['full_name']],
    ['projects', createProject, updateProject, findProject, ['project_code', 'project_name']],
    ['risks', createRisk, updateRisk, findRisk, ['risk_title']],
    ['issues', createIssue, updateIssue, findIssue, ['issue_title']],
    ['changes', createChange, updateChange, findChange, ['change_title']],
    ['assumptions', createAssumption, updateAssumption, findAssumption, ['assumption_title']],
    ['constraints', createConstraint, updateConstraint, findConstraint, ['constraint_title']],
    ['schedule_tasks', createScheduleTask, updateScheduleTask, findScheduleTask, ['task_key', 'task_name']],
    ['documents', createDocument, updateDocument, findDocument, ['document_key', 'title']],
  ]

  for (const [key, createFn, updateFn, findFn, req] of defs) {
    const meta = ENTITY_CATALOG[key]
    registerAdapter({
      ...meta,
      canCreate: (ctx) => canCreate(key, ctx),
      canUpdate: (ctx) => canUpdate(key, ctx),
      validateRow: makeValidate(meta.columns, req),
      findExisting: findFn
        ? async (row, ctx) => findFn(row, ctx)
        : async () => null,
      commitRow: commitFactory(createFn, updateFn, meta.label),
      attachZip: key === 'documents' && attachFilesToRecord
        ? async (ctx, file) => {
            const entries = await matchZipFile(file, ctx.records || [])
            let attached = 0
            for (const m of entries.matched) {
              await attachFilesToRecord(m.recordId, [{ name: m.name, data: m.data }], ctx)
              attached += 1
            }
            return { attached, orphans: entries.orphans, rejected: entries.rejected }
          }
        : undefined,
    })
  }

  for (const key of ['charter_brief', 'mandate', 'business_case']) {
    const meta = ENTITY_CATALOG[key]
    registerAdapter({
      ...meta,
      canCreate: (ctx) => canCreate(key, ctx),
      canUpdate: (ctx) => canUpdate(key, ctx),
      validateRow: (row) => {
        const errors = baseValidateRow(row, meta.columns)
        return { status: errors.length ? 'fail' : 'pass', errors, normalized: row }
      },
      findExisting: async () => null,
      commitRow: async (row, ctx) => {
        if (!applyStructuredDoc) {
          return { status: 'fail', error: 'Structured document save is not wired' }
        }
        if (ctx.duplicateMode === DUPLICATE_MODES.SKIP && ctx.existingId) {
          return { status: 'skipped', recordId: ctx.existingId }
        }
        const res = await applyStructuredDoc({ entityKey: key, fields: row, file: ctx.sourceFile, ctx })
        if (res?.error || res?.success === false) {
          return { status: 'fail', error: res.error || 'Save failed' }
        }
        return {
          status: ctx.existingId ? 'updated' : 'inserted',
          recordId: res.data?.id || res.id,
          displayId: res.data?.display_id || res.displayId,
        }
      },
    })
  }

  return listAdapters()
}
