/**
 * v1361 — Migration Centre (shared UI for Platform, Simulator, Planner).
 * Checklist → entity wizard: template → upload → map → dry-run → confirm → results.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft, CheckCircle2, Download, Loader2, Upload, History, AlertTriangle,
} from 'lucide-react'
import toast from 'react-hot-toast'
import {
  checklistForApp,
  downloadFailedRows,
  downloadTemplate,
  DUPLICATE_MODE_OPTIONS,
  DUPLICATE_MODES,
  ENTITY_CATALOG,
  getAdapter,
  IMPORT_JOB_STATUSES,
  prepareRowsFromFile,
  runCommit,
  runDryRun,
} from '@nidus/shared/bulkImport'
import { createImportJobService } from '@nidus/shared/services/importJobService'
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import { useSuccessModal } from '@nidus/shared/hooks/useSuccessModal'
import DetailAuditTabList from '../DetailAuditTabList.jsx'
import AuditDetailsPanel from '../AuditDetailsPanel.jsx'
import AuditCard from '../AuditCard.jsx'
import AuditField from '../AuditField.jsx'
import FieldLabelWithHelp from '../FieldLabelWithHelp.jsx'
import ColumnMappingStep, { needsMapping } from '../ai/ColumnMappingStep.jsx'
import FillFromFilePanel from './FillFromFilePanel.jsx'
import { dictionaryFromColumns } from '@nidus/shared/utils/importMapping'

const HELP_KEYS = [
  'register:migration_centre:entity',
  'register:migration_centre:duplicate_mode',
  'register:migration_centre:source_file',
  'register:migration_centre:fill_from_file',
]

export default function MigrationCentrePage({
  app = 'platform',
  basePath = '/platform/migration-centre',
  db,
  accountId,
  projectId = null,
  ensureAdapters,
  canOpenEntity,
  onScheduleExchangePath,
}) {
  const navigate = useNavigate()
  const { jobId: routeJobId } = useParams()
  const [search] = useSearchParams()
  const entityParam = search.get('entity')
  const { showSuccess, modal } = useSuccessModal()
  const jobsApi = useMemo(() => (db ? createImportJobService(db) : null), [db])

  const [tab, setTab] = useState(routeJobId ? 'job' : 'checklist')
  const [jobs, setJobs] = useState([])
  const [activeEntity, setActiveEntity] = useState(entityParam || null)

  useEffect(() => {
    if (entityParam && ENTITY_CATALOG[entityParam]) {
      setActiveEntity(entityParam)
      setTab('wizard')
    }
  }, [entityParam])
  const [duplicateMode, setDuplicateMode] = useState(DUPLICATE_MODES.INSERT)
  const [file, setFile] = useState(null)
  const [mappingInput, setMappingInput] = useState(null)
  const [mappedRows, setMappedRows] = useState(null)
  const [dryRun, setDryRun] = useState(null)
  const [busy, setBusy] = useState(false)
  const [job, setJob] = useState(null)
  const [allowed, setAllowed] = useState({})

  const groups = useMemo(() => checklistForApp(app), [app])

  useEffect(() => {
    ensureAdapters?.()
  }, [ensureAdapters])

  const refreshJobs = useCallback(async () => {
    if (!jobsApi || !accountId) return
    try {
      setJobs(await jobsApi.listJobs({ accountId, projectId, limit: 40 }))
    } catch (err) {
      toast.error(err.message || 'Could not load import history')
    }
  }, [jobsApi, accountId, projectId])

  useEffect(() => {
    refreshJobs()
  }, [refreshJobs])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const map = {}
      for (const g of groups) {
        for (const e of g.entities) {
          if (canOpenEntity) map[e.entityKey] = await canOpenEntity(e.entityKey, { projectId, accountId })
          else map[e.entityKey] = true
        }
      }
      if (!cancelled) setAllowed(map)
    })()
    return () => { cancelled = true }
  }, [groups, canOpenEntity, projectId, accountId])

  useEffect(() => {
    if (!routeJobId || !jobsApi) return
    ;(async () => {
      try {
        const j = await jobsApi.getJob(routeJobId)
        setJob(j)
        setTab('job')
      } catch (err) {
        toast.error(err.message || 'Job not found')
      }
    })()
  }, [routeJobId, jobsApi])

  const meta = activeEntity ? ENTITY_CATALOG[activeEntity] : null
  const adapter = activeEntity ? getAdapter(activeEntity) : null

  const startEntity = (key) => {
    if (key === 'schedule_tasks' && onScheduleExchangePath) {
      navigate(onScheduleExchangePath)
      return
    }
    setActiveEntity(key)
    setFile(null)
    setMappingInput(null)
    setMappedRows(null)
    setDryRun(null)
    setTab('wizard')
  }

  const onDownloadTemplate = async (format) => {
    if (!meta) return
    await downloadTemplate(format, {
      title: meta.label,
      filenameBase: `nidus_${meta.entityKey}`,
      columns: meta.columns,
    })
  }

  const afterMapped = async (rows, mapping, conversions) => {
    setMappedRows(rows)
    setMappingInput(null)
    setBusy(true)
    try {
      const ctx = { projectId, accountId, db, app, duplicateMode, sourceFile: file }
      const result = await runDryRun({ adapter: adapter || getAdapter(activeEntity), rows, ctx, duplicateMode })
      setDryRun(result)
      if (jobsApi && accountId) {
        const created = await jobsApi.createJob({
          accountId,
          projectId,
          app,
          entityKey: activeEntity,
          duplicateMode,
          sourceFilename: file?.name,
          sourceBytes: file?.size,
          rowCount: rows.length,
        })
        await jobsApi.updateJob(created.id, {
          status: IMPORT_JOB_STATUSES.AWAITING_CONFIRM,
          mapping_json: mapping || {},
          conversions_json: conversions || {},
          pass_count: result.summary.pass,
          fail_count: result.summary.fail,
          skip_count: result.summary.skip,
        })
        await jobsApi.replaceJobRows(created.id, result.results)
        setJob(created)
        const routed = await jobsApi.routeAfterPrepare({ job: created, file, rowCount: rows.length })
        if (routed.background) {
          toast.success('Large file queued for background processing. You can track it under History.')
          setJob(routed.job)
          setTab('history')
          refreshJobs()
          return
        }
        setJob(await jobsApi.getJob(created.id))
      }
    } catch (err) {
      toast.error(err.message || 'Dry-run failed')
    } finally {
      setBusy(false)
    }
  }

  const onPickFile = async (e) => {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f || !meta) return
    setFile(f)
    setDryRun(null)
    setBusy(true)
    try {
      const prepared = await prepareRowsFromFile({ file: f, columns: meta.columns })
      if (prepared.needsMapping || needsMapping(prepared.headers, dictionaryFromColumns(meta.columns))) {
        setMappingInput({ headers: prepared.headers, rows: prepared.sourceRows })
      } else {
        await afterMapped(prepared.rows, prepared.mapping, {})
      }
    } catch (err) {
      toast.error(err.message || 'Could not read file')
    } finally {
      setBusy(false)
    }
  }

  const onConfirm = async () => {
    if (!dryRun?.canConfirm && !(dryRun?.summary?.pass > 0)) {
      toast.error('Fix failing rows before confirming')
      return
    }
    setBusy(true)
    try {
      const ctx = { projectId, accountId, db, app, duplicateMode, sourceFile: file }
      const committed = await runCommit({
        adapter: adapter || getAdapter(activeEntity),
        dryRunResults: dryRun.results,
        ctx,
        duplicateMode,
      })
      if (jobsApi && job?.id) {
        await jobsApi.updateJob(job.id, {
          status: IMPORT_JOB_STATUSES.COMPLETED,
          inserted_count: committed.summary.inserted,
          updated_count: committed.summary.updated,
          skip_count: committed.summary.skipped,
          fail_count: committed.summary.failed,
          progress_pct: 100,
          completed_at: new Date().toISOString(),
          summary_json: committed.summary,
        })
        await jobsApi.replaceJobRows(
          job.id,
          dryRun.results.map((r) => {
            const c = committed.results.find((x) => x.index === r.index)
            return {
              ...r,
              status: c?.status || r.status,
              recordId: c?.recordId,
              displayId: c?.displayId,
              error: c?.error,
            }
          }),
        )
      }
      showSuccess({
        recordId: job?.display_id || job?.id || meta?.label,
        operation: 'created',
        message: `Import finished: ${committed.summary.inserted} inserted, ${committed.summary.updated} updated, ${committed.summary.skipped} skipped, ${committed.summary.failed} failed.`,
      })
      setTab('history')
      refreshJobs()
    } catch (err) {
      toast.error(err.message || 'Commit failed')
    } finally {
      setBusy(false)
    }
  }

  const onFillApply = ({ fields, file: src }) => {
    setFile(src || file)
    setMappedRows([fields])
    ;(async () => {
      setBusy(true)
      try {
        const result = await runDryRun({
          adapter: adapter || getAdapter(activeEntity),
          rows: [fields],
          ctx: { projectId, accountId, db, app, duplicateMode, sourceFile: src },
          duplicateMode,
        })
        setDryRun(result)
      } catch (err) {
        toast.error(err.message || 'Could not validate proposed fields')
      } finally {
        setBusy(false)
      }
    })()
  }

  return (
    <FieldHelpScope helpKeys={HELP_KEYS}>
      <div className="w-full px-3 sm:px-4 lg:px-5 xl:px-6 py-6">
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white mb-4 flex items-center gap-2"
        >
          <ArrowLeft className="h-4 w-4" />
          Back
        </button>

        <div className="flex flex-wrap items-start justify-between gap-3 mb-6">
          <div>
            <h1 className="text-2xl font-semibold text-gray-900 dark:text-gray-100">Migration Centre</h1>
            <p className="text-sm text-gray-700 dark:text-gray-200 mt-1">
              Import people, projects, RAID, schedule, documents, and fill structured PM documents from files.
            </p>
          </div>
        </div>

        <DetailAuditTabList
          tabs={[
            { value: 'checklist', label: 'Checklist' },
            { value: 'wizard', label: 'Import' },
            { value: 'history', label: 'History' },
            { value: 'job', label: 'Job detail' },
          ]}
          activeTab={tab}
          onChange={setTab}
        />

        {tab === 'checklist' && (
          <div className="mt-4 space-y-6">
            {groups.map((g) => (
              <section key={g.id} className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4">
                <h2 className="text-lg font-medium text-gray-900 dark:text-gray-100 mb-3">{g.label}</h2>
                <ul className="space-y-2">
                  {g.entities.map((e) => {
                    const ok = allowed[e.entityKey] !== false
                    return (
                      <li key={e.entityKey} className="flex flex-wrap items-center justify-between gap-2 py-2 border-b border-gray-100 dark:border-gray-700 last:border-0">
                        <div>
                          <div className="font-medium text-gray-900 dark:text-gray-100">{e.label}</div>
                          <div className="text-sm text-gray-700 dark:text-gray-200">{e.description}</div>
                          {!ok && (
                            <div className="text-xs text-amber-700 dark:text-amber-300 mt-1 flex items-center gap-1">
                              <AlertTriangle className="h-3 w-3" /> You need create permission for this type
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={!ok}
                          onClick={() => startEntity(e.entityKey)}
                          className="px-3 py-1.5 rounded-md bg-blue-600 text-white text-sm disabled:opacity-50"
                        >
                          Open
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </section>
            ))}
          </div>
        )}

        {tab === 'wizard' && meta && (
          <div className="mt-4 space-y-4">
            <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4 space-y-4">
              <h2 className="text-lg font-medium text-gray-900 dark:text-gray-100">Import: {meta.label}</h2>

              <div>
                <FieldLabelWithHelp helpKey="register:migration_centre:duplicate_mode" htmlFor="mc-dup" className="text-sm font-medium text-gray-900 dark:text-gray-100">
                  Duplicate handling
                </FieldLabelWithHelp>
                <select
                  id="mc-dup"
                  className="mt-1 w-full max-w-md rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100 text-sm px-2 py-1.5"
                  value={duplicateMode}
                  onChange={(e) => setDuplicateMode(e.target.value)}
                >
                  {DUPLICATE_MODE_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => onDownloadTemplate('xlsx')} className="inline-flex items-center gap-2 px-3 py-1.5 rounded-md border border-gray-300 dark:border-gray-600 text-sm text-gray-800 dark:text-gray-100">
                  <Download className="h-4 w-4" /> Excel template
                </button>
                <button type="button" onClick={() => onDownloadTemplate('csv')} className="inline-flex items-center gap-2 px-3 py-1.5 rounded-md border border-gray-300 dark:border-gray-600 text-sm text-gray-800 dark:text-gray-100">
                  <Download className="h-4 w-4" /> CSV template
                </button>
                <button type="button" onClick={() => onDownloadTemplate('json')} className="inline-flex items-center gap-2 px-3 py-1.5 rounded-md border border-gray-300 dark:border-gray-600 text-sm text-gray-800 dark:text-gray-100">
                  <Download className="h-4 w-4" /> JSON template
                </button>
              </div>

              {meta.singleRecord ? (
                <FillFromFilePanel
                  documentFields={meta.documentFields || meta.columns}
                  db={db}
                  onApply={onFillApply}
                  disabled={busy}
                />
              ) : (
                <div>
                  <FieldLabelWithHelp helpKey="register:migration_centre:source_file" htmlFor="mc-file" className="text-sm font-medium text-gray-900 dark:text-gray-100">
                    Source file
                  </FieldLabelWithHelp>
                  <label className="mt-2 inline-flex items-center gap-2 px-3 py-1.5 rounded-md bg-blue-600 text-white text-sm cursor-pointer">
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                    Upload Excel / CSV / JSON
                    <input id="mc-file" type="file" className="hidden" accept=".xlsx,.xls,.csv,.json" onChange={onPickFile} disabled={busy} />
                  </label>
                  {file && <p className="text-sm text-gray-700 dark:text-gray-200 mt-2">{file.name}</p>}
                </div>
              )}
            </div>

            {mappingInput && (
              <ColumnMappingStep
                target={activeEntity}
                templateLabel={meta.label}
                columns={meta.columns}
                headers={mappingInput.headers}
                rows={mappingInput.rows}
                onCancel={() => setMappingInput(null)}
                onConfirm={({ rows, mapping, conversions }) => afterMapped(rows, mapping, conversions)}
              />
            )}

            {dryRun && (
              <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4 space-y-3">
                <h3 className="font-medium text-gray-900 dark:text-gray-100">Dry-run preview</h3>
                <p className="text-sm text-gray-700 dark:text-gray-200">
                  Pass {dryRun.summary.pass} · Fail {dryRun.summary.fail} · Skip {dryRun.summary.skip}
                </p>
                <div className="overflow-x-auto max-h-80">
                  <table className="min-w-full text-sm">
                    <thead className="bg-gray-50 dark:bg-gray-700">
                      <tr>
                        <th className="px-2 py-1 text-left text-gray-900 dark:text-gray-100">#</th>
                        <th className="px-2 py-1 text-left text-gray-900 dark:text-gray-100">Status</th>
                        <th className="px-2 py-1 text-left text-gray-900 dark:text-gray-100">Action</th>
                        <th className="px-2 py-1 text-left text-gray-900 dark:text-gray-100">Errors</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dryRun.results.slice(0, 200).map((r) => (
                        <tr key={r.index} className="border-t border-gray-100 dark:border-gray-700">
                          <td className="px-2 py-1 text-gray-800 dark:text-gray-200">{r.index + 1}</td>
                          <td className="px-2 py-1 text-gray-800 dark:text-gray-200">{r.status}</td>
                          <td className="px-2 py-1 text-gray-800 dark:text-gray-200">{r.action || '—'}</td>
                          <td className="px-2 py-1 text-red-600 dark:text-red-400">{(r.errors || []).join('; ')}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy || dryRun.summary.pass + dryRun.summary.skip === 0}
                    onClick={onConfirm}
                    className="inline-flex items-center gap-2 px-3 py-1.5 rounded-md bg-blue-600 text-white text-sm disabled:opacity-50"
                  >
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                    Confirm import
                  </button>
                  {dryRun.summary.fail > 0 && (
                    <button
                      type="button"
                      onClick={() => downloadFailedRows({ title: meta.label, columns: meta.columns, dryRunResults: dryRun.results, filenameBase: `${meta.entityKey}_failed` })}
                      className="px-3 py-1.5 rounded-md border border-gray-300 dark:border-gray-600 text-sm text-gray-800 dark:text-gray-100"
                    >
                      Download failed rows
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {tab === 'history' && (
          <div className="mt-4 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 overflow-hidden">
            <div className="px-4 py-3 flex items-center gap-2 border-b border-gray-200 dark:border-gray-700">
              <History className="h-4 w-4 text-gray-700 dark:text-gray-200" />
              <h2 className="font-medium text-gray-900 dark:text-gray-100">Import jobs</h2>
            </div>
            <table className="min-w-full text-sm">
              <thead className="bg-gray-50 dark:bg-gray-700">
                <tr>
                  <th className="px-3 py-2 text-left text-gray-900 dark:text-gray-100">Job</th>
                  <th className="px-3 py-2 text-left text-gray-900 dark:text-gray-100">Entity</th>
                  <th className="px-3 py-2 text-left text-gray-900 dark:text-gray-100">Status</th>
                  <th className="px-3 py-2 text-left text-gray-900 dark:text-gray-100">Rows</th>
                  <th className="px-3 py-2 text-left text-gray-900 dark:text-gray-100">Created</th>
                </tr>
              </thead>
              <tbody>
                {jobs.length === 0 && (
                  <tr><td colSpan={5} className="px-3 py-6 text-gray-700 dark:text-gray-200">No import jobs yet.</td></tr>
                )}
                {jobs.map((j) => (
                  <tr key={j.id} className="border-t border-gray-100 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700/50">
                    <td className="px-3 py-2">
                      <Link className="font-mono text-blue-600 dark:text-blue-400" to={`${basePath}/${j.display_id || j.id}`} onClick={() => { setJob(j); setTab('job') }}>
                        {j.display_id || j.id.slice(0, 8)}
                      </Link>
                    </td>
                    <td className="px-3 py-2 text-gray-800 dark:text-gray-200">{j.entity_key}</td>
                    <td className="px-3 py-2 text-gray-800 dark:text-gray-200">{j.status}</td>
                    <td className="px-3 py-2 text-gray-800 dark:text-gray-200">{j.row_count}</td>
                    <td className="px-3 py-2 text-gray-800 dark:text-gray-200">{j.created_at ? new Date(j.created_at).toLocaleString() : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'job' && (
          <div className="mt-4 space-y-4">
            {!job ? (
              <p className="text-gray-700 dark:text-gray-200">Select a job from History.</p>
            ) : (
              <>
                <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4">
                  <h2 className="text-lg font-medium text-gray-900 dark:text-gray-100 mb-2">
                    Job {job.display_id || job.id}
                  </h2>
                  <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm">
                    <div><dt className="text-gray-600 dark:text-gray-300">Entity</dt><dd className="text-gray-900 dark:text-gray-100">{job.entity_key}</dd></div>
                    <div><dt className="text-gray-600 dark:text-gray-300">Status</dt><dd className="text-gray-900 dark:text-gray-100">{job.status}</dd></div>
                    <div><dt className="text-gray-600 dark:text-gray-300">Mode</dt><dd className="text-gray-900 dark:text-gray-100">{job.duplicate_mode}</dd></div>
                    <div><dt className="text-gray-600 dark:text-gray-300">File</dt><dd className="text-gray-900 dark:text-gray-100">{job.source_filename || '—'}</dd></div>
                    <div><dt className="text-gray-600 dark:text-gray-300">Counts</dt>
                      <dd className="text-gray-900 dark:text-gray-100">
                        rows {job.row_count} · pass {job.pass_count} · fail {job.fail_count} · inserted {job.inserted_count} · updated {job.updated_count}
                      </dd>
                    </div>
                  </dl>
                </div>
                <AuditDetailsPanel>
                  <AuditCard title="Identity">
                    <AuditField label="Display ID" value={job.display_id || '—'} />
                    <AuditField label="Entity" value={job.entity_key} />
                    <AuditField label="App" value={job.app} />
                  </AuditCard>
                  <AuditCard title="Classification">
                    <AuditField label="Status" value={job.status} />
                    <AuditField label="Duplicate mode" value={job.duplicate_mode} />
                    <AuditField label="Project" value={job.project_id || '—'} />
                  </AuditCard>
                  <AuditCard title="Record history">
                    <AuditField label="Created" value={job.created_at ? new Date(job.created_at).toLocaleString() : '—'} />
                    <AuditField label="Updated" value={job.updated_at ? new Date(job.updated_at).toLocaleString() : '—'} />
                    <AuditField label="Completed" value={job.completed_at ? new Date(job.completed_at).toLocaleString() : '—'} />
                  </AuditCard>
                </AuditDetailsPanel>
              </>
            )}
          </div>
        )}

        {modal}
      </div>
    </FieldHelpScope>
  )
}
