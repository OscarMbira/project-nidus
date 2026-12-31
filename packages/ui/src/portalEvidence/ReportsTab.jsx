/**
 * v1371 — Reports tab (P7, P9): publish a highlight report (kept as a snapshot) or a PDF file to the portal's
 * Reports section. Platform guests are emailed when a report is published.
 */
import { useState } from 'react'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { useUnsavedChangesGuard } from '@nidus/shared/context/UnsavedChangesContext'
import { publishReport, reportFolder, teamFileLink, unpublishReport, uploadPortalFile } from '@nidus/shared/portalEvidence/portalService.js'
import SimpleRecordList from '../SimpleRecordList'
import SelectField from '../SelectField'
import FieldLabelWithHelp from '../FieldLabelWithHelp.jsx'
import { Chip, ErrorLine, inputClass, muted, panel, primaryBtn, smallBtn, useHelpSchema } from './common.jsx'

const EMPTY = { kind: 'highlight', sourceId: '', title: '', file: null }

export default function ReportsTab({ portal, state, dates, run, confirm }) {
  const { db, app } = useAppConfig()
  const schema = useHelpSchema()
  const sim = app === 'simulator'
  const [form, setForm] = useState(EMPTY)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const dirty = Boolean(form.sourceId || form.title || form.file)
  useUnsavedChangesGuard(dirty)

  const openFile = async (r) => {
    setError('')
    try {
      window.open(await teamFileLink(db, 'portal-evidence', r.storage_path), '_blank', 'noopener')
    } catch (e) {
      setError(e.message)
    }
  }

  const publish = async () => {
    setError('')
    if (form.kind === 'highlight' && !form.sourceId) { setError('Choose a highlight report.'); return }
    if (form.kind === 'file' && !form.file) { setError('Choose a PDF file.'); return }
    if (form.kind === 'file' && form.file.type && form.file.type !== 'application/pdf') { setError('Choose a PDF file.'); return }
    setBusy(true)
    try {
      const file = form.kind === 'file' ? await uploadPortalFile(db, reportFolder(app, state.project_id), form.file) : null
      const done = await run(() => publishReport(db, portal.id, {
        kind: form.kind,
        sourceId: form.kind === 'highlight' ? form.sourceId : null,
        title: form.title.trim() || null,
        file: file && { bucket: file.bucket, path: file.path, name: file.name },
      }), {
        recordId: form.title.trim() || (file?.name) || 'Report',
        operation: 'created',
        message: sim ? 'The report is in the portal’s Reports section.' : 'The report is in the portal’s Reports section and guests have been emailed.',
      })
      if (done) setForm(EMPTY)
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const unpublish = async (r) => {
    const ok = await confirm({ title: `Remove ${r.title} from the portal?`, message: 'Guests no longer see it. It stays in this list as removed.', confirmLabel: 'Remove', danger: true })
    if (!ok) return
    await run(() => unpublishReport(db, r.id), { recordId: r.title, operation: 'updated', message: 'The report is removed from the portal.' })
  }

  const columns = [
    { key: 'title', label: 'Report', primary: true },
    { key: 'kind', label: 'Type', render: (r) => (r.kind === 'file' ? 'PDF file' : 'Highlight report') },
    { key: 'published_at', label: 'Published', render: (r) => dates.when(r.published_at), sortValue: (r) => r.published_at || '' },
    { key: 'published_by', label: 'Published by' },
    { key: 'state', label: 'Shown', render: (r) => (r.unpublished_at ? <Chip>Removed</Chip> : <Chip tone="green">Shown</Chip>), sortValue: (r) => (r.unpublished_at ? 1 : 0) },
    {
      key: 'actions',
      label: 'Actions',
      sortValue: () => '',
      render: (r) => (
        <div className="flex gap-1" onClick={(e) => e.stopPropagation()} role="presentation">
          {r.kind === 'file' && r.storage_path && <button type="button" className={smallBtn} onClick={() => openFile(r)}>Open</button>}
          {state.can_manage && !r.unpublished_at && <button type="button" className={smallBtn} onClick={() => unpublish(r)}>Remove</button>}
        </div>
      ),
    },
  ]

  const highlightOptions = state.highlight_reports.map((h) => ({ value: h.id, label: `${h.title}${h.report_date ? ` · ${dates.date(h.report_date)}` : ''}` }))

  return (
    <section className="space-y-4" aria-label="Reports">
      <p className={`text-sm ${muted}`}>Reports shown in the portal’s {state.wording?.reports || 'Reports'} section.</p>
      <ErrorLine message={error} />
      {state.can_manage && (
        <div className={`${panel} p-4 space-y-3`}>
          <h2 className="text-sm font-semibold text-gray-900 dark:text-gray-100">Publish a report</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <FieldLabelWithHelp helpKey={`${schema}.portal_reports.kind`} htmlFor="pe-report-kind" className="block text-sm font-medium mb-1">Type</FieldLabelWithHelp>
              <select id="pe-report-kind" className={inputClass} value={form.kind} onChange={(e) => setForm({ ...EMPTY, kind: e.target.value })}>
                <option value="highlight">Highlight report</option>
                <option value="file">PDF file</option>
              </select>
            </div>
            {form.kind === 'highlight' ? (
              <div>
                <FieldLabelWithHelp helpKey={`${schema}.portal_reports.source_id`} htmlFor="pe-report-source" className="block text-sm font-medium mb-1" listOptions={false}>Highlight report</FieldLabelWithHelp>
                {highlightOptions.length
                  ? <SelectField id="pe-report-source" options={highlightOptions} value={form.sourceId} onChange={(v) => setForm((f) => ({ ...f, sourceId: v }))} placeholder="Choose a highlight report…" />
                  : <p className={`text-sm ${muted}`}>This project has no highlight reports yet.</p>}
              </div>
            ) : (
              <div>
                <FieldLabelWithHelp helpKey={`${schema}.portal_reports.file`} htmlFor="pe-report-file" className="block text-sm font-medium mb-1">PDF file</FieldLabelWithHelp>
                <input id="pe-report-file" type="file" accept="application/pdf,.pdf" className="block w-full text-sm text-gray-700 dark:text-gray-300"
                  onChange={(e) => setForm((f) => ({ ...f, file: e.target.files?.[0] || null }))} />
              </div>
            )}
            <div className="sm:col-span-2">
              <FieldLabelWithHelp helpKey={`${schema}.portal_reports.title`} htmlFor="pe-report-title" className="block text-sm font-medium mb-1">Title</FieldLabelWithHelp>
              <input id="pe-report-title" className={inputClass} maxLength={200} value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} />
            </div>
          </div>
          <button type="button" className={primaryBtn} disabled={busy} onClick={publish}>{busy ? 'Publishing…' : 'Publish report'}</button>
        </div>
      )}
      <SimpleRecordList
        pageId={`${app}-portal-reports`}
        columns={columns}
        rows={state.reports}
        emptyText="No reports published yet."
        searchPlaceholder="Search reports…"
        exportBaseName={`Reports ${portal.portal_name}`}
      />
    </section>
  )
}
