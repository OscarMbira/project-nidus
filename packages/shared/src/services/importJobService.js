/**
 * v1361 — import_jobs persistence + background enqueue helpers.
 * Pass the app-bound Supabase client (`platformDb` / `simDb`).
 */
import { IMPORT_JOB_STATUSES, shouldProcessInBackground } from '../bulkImport/constants.js'

const JOB_TABLE = 'import_jobs'
const ROW_TABLE = 'import_job_rows'
const BUCKET = 'import-uploads'

export function createImportJobService(db) {
  if (!db) throw new Error('importJobService requires a Supabase client')

  async function currentUserId() {
    const { data: { user } } = await db.auth.getUser()
    if (!user) return null
    const { data } = await db.from('users').select('id').eq('auth_user_id', user.id).eq('is_deleted', false).maybeSingle()
    return data?.id || null
  }

  async function createJob({
    organisationId,
    accountId = organisationId,
    projectId = null,
    app = 'platform',
    entityKey,
    duplicateMode = 'insert',
    sourceFilename = null,
    sourcePath = null,
    sourceBytes = null,
    rowCount = 0,
  }) {
    const createdBy = await currentUserId()
    const payload = {
      account_id: accountId || organisationId,
      project_id: projectId,
      app,
      entity_key: entityKey,
      duplicate_mode: duplicateMode,
      status: IMPORT_JOB_STATUSES.DRAFT,
      source_filename: sourceFilename,
      source_path: sourcePath,
      source_bytes: sourceBytes,
      row_count: rowCount,
      created_by: createdBy,
      updated_by: createdBy,
    }
    const { data, error } = await db.from(JOB_TABLE).insert(payload).select('*').single()
    if (error) throw error
    return data
  }

  async function updateJob(jobId, patch) {
    const updatedBy = await currentUserId()
    const { data, error } = await db
      .from(JOB_TABLE)
      .update({ ...patch, updated_by: updatedBy, updated_at: new Date().toISOString() })
      .eq('id', jobId)
      .select('*')
      .single()
    if (error) throw error
    return data
  }

  async function getJob(jobIdOrDisplay) {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(jobIdOrDisplay)
    let q = db.from(JOB_TABLE).select('*')
    q = isUuid ? q.eq('id', jobIdOrDisplay) : q.eq('display_id', jobIdOrDisplay)
    const { data, error } = await q.maybeSingle()
    if (error) throw error
    return data
  }

  async function listJobs({ organisationId, accountId = organisationId, projectId = null, limit = 50 } = {}) {
    let q = db
      .from(JOB_TABLE)
      .select('*')
      .eq('account_id', accountId || organisationId)
      .order('created_at', { ascending: false })
      .limit(limit)
    if (projectId) q = q.eq('project_id', projectId)
    const { data, error } = await q
    if (error) throw error
    return data || []
  }

  async function replaceJobRows(jobId, rows = []) {
    await db.from(ROW_TABLE).delete().eq('import_job_id', jobId)
    if (!rows.length) return []
    const chunk = 500
    const inserted = []
    for (let i = 0; i < rows.length; i += chunk) {
      const slice = rows.slice(i, i + chunk).map((r) => ({
        import_job_id: jobId,
        row_index: r.index ?? r.row_index,
        status: r.status,
        action: r.action || null,
        payload: r.normalized || r.payload || {},
        errors: r.errors || (r.error ? [r.error] : []),
        warnings: r.warnings || [],
        existing_id: r.existingId || r.existing_id || null,
        result_record_id: r.recordId || r.result_record_id || null,
        result_display_id: r.displayId || r.result_display_id || null,
      }))
      const { data, error } = await db.from(ROW_TABLE).insert(slice).select('id, row_index, status')
      if (error) throw error
      inserted.push(...(data || []))
    }
    return inserted
  }

  async function listJobRows(jobId, { status } = {}) {
    let q = db.from(ROW_TABLE).select('*').eq('import_job_id', jobId).order('row_index')
    if (status) q = q.eq('status', status)
    const { data, error } = await q
    if (error) throw error
    return data || []
  }

  async function uploadSourceFile({ organisationId, accountId = organisationId, jobId, file }) {
    const org = accountId || organisationId
    const path = `${org}/${jobId}/${file.name}`
    const { error } = await db.storage.from(BUCKET).upload(path, file, { upsert: true, contentType: file.type || undefined })
    if (error) throw error
    return path
  }

  async function enqueueProcess(jobId) {
    const { data, error } = await db.rpc('enqueue_import_job', { p_job_id: jobId })
    if (error) throw error
    return data
  }

  async function routeAfterPrepare({ job, file, rowCount }) {
    const background = shouldProcessInBackground({ rowCount, byteSize: file?.size || job.source_bytes || 0 })
    if (!background) return { background: false, job }
    const path = job.source_path || (file ? await uploadSourceFile({
      accountId: job.account_id,
      jobId: job.id,
      file,
    }) : null)
    const updated = await updateJob(job.id, {
      status: IMPORT_JOB_STATUSES.QUEUED,
      source_path: path,
      source_filename: file?.name || job.source_filename,
      source_bytes: file?.size || job.source_bytes,
      row_count: rowCount,
    })
    await enqueueProcess(job.id)
    return { background: true, job: updated }
  }

  return {
    BUCKET,
    createJob,
    updateJob,
    getJob,
    listJobs,
    replaceJobRows,
    listJobRows,
    uploadSourceFile,
    enqueueProcess,
    routeAfterPrepare,
    shouldProcessInBackground,
  }
}
