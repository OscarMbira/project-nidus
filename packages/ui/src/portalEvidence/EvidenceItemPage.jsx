/**
 * v1371 — one evidence item (P6, P10), a routed page (rule 65): <portal>/evidence/new · /evidence/:ref · /evidence/:ref/edit.
 * :ref is the evidence reference (rule 16.1) or its id. Files are uploaded (25 MB each) or picked from the project's
 * field-capture photos and register attachments. Members save drafts; the project manager or a PMO admin publishes.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Paperclip } from 'lucide-react'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import { useUnsavedChangesGuard } from '@nidus/shared/context/UnsavedChangesContext'
import { useSuccessModal } from '@nidus/shared/hooks/useSuccessModal'
import {
  MAX_FILE_BYTES, evidenceAction, evidenceFolder, getEvidence, getPickableFiles, getTeamState, resolvePortal, saveEvidence,
  teamFileLink, uploadPortalFile,
} from '@nidus/shared/portalEvidence/portalService.js'
import DetailAuditTabList from '../DetailAuditTabList.jsx'
import AuditDetailsPanel from '../AuditDetailsPanel.jsx'
import AuditCard from '../AuditCard.jsx'
import AuditField from '../AuditField.jsx'
import FieldLabelWithHelp from '../FieldLabelWithHelp.jsx'
import SelectField from '../SelectField'
import ExportRecordMenu from '../ExportRecordMenu.jsx'
import RowActionButton from '../RowActionButton.jsx'
import { useConfirmDialog } from '../ConfirmDialog.jsx'
import {
  BackButton, ErrorLine, EvidenceStatus, ModuleOff, PageTitle, SOURCE_LABELS, dangerBtn, fileSize, inputClass, muted, panel,
  primaryBtn, secondaryBtn, smallBtn, useDates, useHelpSchema,
} from './common.jsx'

const newId = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `${Date.now().toString(16)}-0000-4000-8000-${Math.random().toString(16).slice(2, 14).padEnd(12, '0')}`)

export default function EvidenceItemPage({ mode = 'view' }) {
  const { id: portalKey, ref } = useParams()
  const navigate = useNavigate()
  const { db, app } = useAppConfig()
  const schema = useHelpSchema()
  const { showSuccess, modal } = useSuccessModal()
  const { confirm, dialog } = useConfirmDialog()
  const creating = mode === 'create'
  const editing = mode === 'edit' || creating
  const itemId = useRef(newId())
  const [portal, setPortal] = useState(undefined)
  const [team, setTeam] = useState(null)
  const [item, setItem] = useState(null)
  const [canManage, setCanManage] = useState(false)
  const [form, setForm] = useState({ title: '', milestoneId: '', note: '' })
  const [start, setStart] = useState(null)
  const [uploads, setUploads] = useState([])
  const [picked, setPicked] = useState([])
  const [removed, setRemoved] = useState([])
  const [pickable, setPickable] = useState(null)
  const [tab, setTab] = useState('details')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [moduleOff, setModuleOff] = useState(false)
  const dates = useDates(app === 'simulator' ? null : portal?.project_id)

  const load = useCallback(async () => {
    setError('')
    try {
      const p = await resolvePortal(db, portalKey)
      if (!p) { setPortal(null); return }
      const [state, got] = await Promise.all([getTeamState(db, p.id), creating ? null : getEvidence(db, p.id, ref)])
      // The form shows once everything it needs has loaded, so nothing typed or chosen is overwritten.
      setTeam(state)
      setPortal(p)
      if (got) {
        setItem(got.item)
        setCanManage(Boolean(got.can_manage))
        const next = { title: got.item.title || '', milestoneId: got.item.milestone_id || '', note: got.item.note || '' }
        setForm(next)
        setStart(next)
      } else {
        setCanManage(Boolean(state?.can_manage))
        setStart({ title: '', milestoneId: '', note: '' })
      }
    } catch (e) {
      if (e.reason === 'module_off') setModuleOff(true)
      else setError(e.message)
      setPortal((prev) => (prev === undefined ? null : prev))
    }
  }, [db, portalKey, ref, creating])

  useEffect(() => {
    let cancelled = false
    Promise.resolve().then(() => { if (!cancelled) load() })
    return () => { cancelled = true }
  }, [load])

  const dirty = editing && start !== null && (
    form.title !== start.title || form.milestoneId !== start.milestoneId || form.note !== start.note
    || uploads.length > 0 || picked.length > 0 || removed.length > 0)
  const { confirmDiscard } = useUnsavedChangesGuard(dirty, 'You have unsaved changes to this evidence.')

  const milestoneOptions = useMemo(() => (team?.milestones || []).map((m) => ({ value: m.id, label: m.name })), [team])
  const milestoneName = (mid) => team?.milestones?.find((m) => m.id === mid)?.name || '—'
  const keptFiles = (item?.files || []).filter((f) => !removed.includes(f.id))
  const fileCount = keptFiles.length + uploads.length + picked.length
  const canEdit = item ? (canManage || item.status === 'draft') : true
  const viewPath = (r) => (creating ? `../${encodeURIComponent(r)}` : '..')

  const addUploads = (list) => {
    setError('')
    const files = Array.from(list || [])
    const tooBig = files.find((f) => f.size > MAX_FILE_BYTES)
    if (tooBig) setError(`${tooBig.name} is larger than 25 MB.`)
    setUploads((u) => [...u, ...files.filter((f) => f.size <= MAX_FILE_BYTES)])
  }

  const openPicker = async () => {
    setError('')
    try {
      setPickable(await getPickableFiles(db, portal.id))
    } catch (e) {
      setError(e.message)
    }
  }

  const togglePick = (f) => setPicked((list) => (list.some((x) => x.source_id === f.source_id && x.path === f.path)
    ? list.filter((x) => !(x.source_id === f.source_id && x.path === f.path))
    : [...list, f]))

  const openFile = async (f) => {
    setError('')
    try {
      window.open(await teamFileLink(db, f.bucket, f.path), '_blank', 'noopener')
    } catch (e) {
      setError(e.message)
    }
  }

  const save = async () => {
    setError('')
    if (!form.title.trim()) { setError('Enter a title.'); return }
    setBusy(true)
    try {
      const target = item?.id || itemId.current
      const folder = evidenceFolder(app, team.project_id, target)
      const uploaded = []
      for (const file of uploads) {
        // Files go one at a time so a slow connection does not time out every upload together.
        uploaded.push(await uploadPortalFile(db, folder, file))
      }
      const res = await saveEvidence(db, portal.id, {
        id: target,
        milestoneId: form.milestoneId || null,
        title: form.title.trim(),
        note: form.note.trim() || null,
        addFiles: [...uploaded, ...picked.map((f) => ({ source: f.source, source_id: f.source_id, bucket: f.bucket, path: f.path, name: f.name, mime_type: f.mime_type, size: f.size }))],
        removeFileIds: removed,
      })
      setStart({ ...form })
      setUploads([]); setPicked([]); setRemoved([])
      const display = res?.reference || form.title.trim()
      showSuccess({
        recordId: display,
        operation: creating ? 'created' : 'updated',
        message: 'Saved as a draft until it is published.',
        onOk: () => navigate(viewPath(display), { relative: 'path', replace: true }),
      })
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const act = async (action) => {
    if (action === 'delete' || action === 'unpublish') {
      const ok = await confirm(action === 'delete'
        ? { title: `Delete ${item.reference || item.title}?`, message: 'Its files are no longer shown to guests.', confirmLabel: 'Delete', danger: true }
        : { title: `Unpublish ${item.reference || item.title}?`, message: 'Guests no longer see it.', confirmLabel: 'Unpublish' })
      if (!ok) return
    }
    setBusy(true)
    setError('')
    try {
      await evidenceAction(db, item.id, action)
      if (action === 'delete') {
        showSuccess({ recordId: item.reference || item.title, operation: 'deleted', message: 'The evidence is removed.', onOk: () => navigate('../..', { relative: 'path', replace: true }) })
      } else {
        await load()
        showSuccess({ recordId: item.reference || item.title, operation: 'updated', message: action === 'publish' ? 'Guests can now see this evidence.' : 'This evidence is back to draft.' })
      }
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const cancel = () => {
    const go = () => (creating ? navigate(-1) : navigate('..', { relative: 'path' }))
    if (dirty) confirmDiscard(go)
    else go()
  }

  if (portal === undefined && !moduleOff) return <div className={`p-8 ${muted}`}>Loading…</div>
  if (moduleOff) return <div className="px-4 py-6 max-w-3xl mx-auto"><BackButton /><ModuleOff /></div>
  if (!portal || (!creating && !item)) {
    return (
      <div className="px-4 py-6 max-w-3xl mx-auto">
        <BackButton />
        <ErrorLine message={error} />
        <p className={`text-sm ${muted}`}>This evidence could not be found.</p>
      </div>
    )
  }

  const helpKeys = ['title', 'milestone_id', 'note'].map((c) => `${schema}.portal_evidence_items.${c}`).concat(`${schema}.portal_evidence_files.files`)
  const title = creating ? 'Add evidence' : (editing ? `Edit ${item.reference || item.title}` : item.title)
  const exportSections = [{
    title: 'Evidence',
    fields: [
      { key: 'reference', label: 'ID', fact: true },
      { key: 'title', label: 'Title', fact: true },
      { key: 'milestone', label: 'Milestone', fact: true },
      { key: 'status', label: 'Status', fact: true },
      { key: 'note', label: 'Note' },
      { key: 'files', label: 'Files', table: { headers: ['File', 'Source', 'Size'], rows: (item?.files || []).map((f) => [f.name, SOURCE_LABELS[f.source] || f.source, fileSize(f.size)]) } },
    ],
  }]
  const exportRecord = item && {
    reference: item.reference || '',
    title: item.title,
    milestone: milestoneName(item.milestone_id),
    status: item.status === 'published' ? 'Published' : 'Draft',
    note: item.note || '',
    files: (item.files || []).map((f) => f.name).join('\n'),
  }

  return (
    <div className="text-gray-900 dark:text-gray-100 px-4 py-6">
      <div className="max-w-3xl mx-auto space-y-4">
        <BackButton label={`Back to ${portal.portal_name}`} />
        <PageTitle title={title} subtitle={item ? <>{item.reference} · <EvidenceStatus status={item.status} /></> : portal.portal_name}>
          {!editing && canEdit && <button type="button" className={secondaryBtn} onClick={() => navigate('edit')}>Edit</button>}
          {!editing && canManage && item.status === 'draft' && <button type="button" className={primaryBtn} disabled={busy} onClick={() => act('publish')}>Publish</button>}
          {!editing && canManage && item.status === 'published' && <button type="button" className={secondaryBtn} disabled={busy} onClick={() => act('unpublish')}>Unpublish</button>}
          {!editing && canEdit && <button type="button" className={dangerBtn} disabled={busy} onClick={() => act('delete')}>Delete</button>}
          {!editing && <ExportRecordMenu sections={exportSections} record={exportRecord} baseFilename={`Evidence ${item.reference || item.title}`} />}
        </PageTitle>
        <ErrorLine message={error} />
        <DetailAuditTabList activeTab={tab} onChange={setTab} />

        {tab === 'audit' && (item ? (
          <AuditDetailsPanel description="Who added, changed or published this evidence.">
            <AuditCard title="Identity">
              <AuditField label="ID" value={item.reference || '—'} />
              <AuditField label="Title" value={item.title} />
            </AuditCard>
            <AuditCard title="Classification">
              <AuditField label="Status" value={item.status === 'published' ? 'Published' : 'Draft'} />
              <AuditField label="Milestone" value={milestoneName(item.milestone_id)} />
              <AuditField label="Portal" value={portal.portal_name} />
            </AuditCard>
            <AuditCard title="Record history">
              <AuditField label="Added by" value={item.created_by || '—'} />
              <AuditField label="Added" value={dates.when(item.created_at)} />
              <AuditField label="Last changed by" value={item.updated_by || '—'} />
              <AuditField label="Last changed" value={dates.when(item.updated_at)} />
              <AuditField label="Published by" value={item.published_by || '—'} />
              <AuditField label="Published" value={item.published_at ? dates.when(item.published_at) : '—'} />
            </AuditCard>
          </AuditDetailsPanel>
        ) : <p className={`${panel} p-4 text-sm ${muted}`}>Audit details appear after this record is saved.</p>)}

        {tab === 'details' && (
          <FieldHelpScope helpKeys={helpKeys} formKey="portal-evidence-item">
            <fieldset disabled={!editing || busy} className={`${panel} p-4 space-y-4`}>
              <legend className="sr-only">Evidence</legend>
              <div>
                <FieldLabelWithHelp helpKey={`${schema}.portal_evidence_items.title`} htmlFor="pe-ev-title" className="block text-sm font-medium mb-1" required>Title</FieldLabelWithHelp>
                <input id="pe-ev-title" className={inputClass} maxLength={200} required value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} />
              </div>
              <div>
                <FieldLabelWithHelp helpKey={`${schema}.portal_evidence_items.milestone_id`} htmlFor="pe-ev-milestone" className="block text-sm font-medium mb-1" listOptions={false}>Milestone</FieldLabelWithHelp>
                {editing
                  ? <SelectField id="pe-ev-milestone" options={[{ value: '', label: 'No milestone' }, ...milestoneOptions]} value={form.milestoneId} onChange={(v) => setForm((f) => ({ ...f, milestoneId: v }))} placeholder="No milestone" />
                  : <p className="text-sm">{milestoneName(form.milestoneId)}</p>}
              </div>
              <div>
                <FieldLabelWithHelp helpKey={`${schema}.portal_evidence_items.note`} htmlFor="pe-ev-note" className="block text-sm font-medium mb-1">Note</FieldLabelWithHelp>
                <textarea id="pe-ev-note" rows={4} maxLength={2000} className={inputClass} value={form.note} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))} />
              </div>
            </fieldset>

            <section className={`${panel} p-4 space-y-3 mt-4`} aria-label="Files">
              <FieldLabelWithHelp helpKey={`${schema}.portal_evidence_files.files`} htmlFor="pe-ev-upload" className="text-sm font-semibold">Files ({fileCount})</FieldLabelWithHelp>
              <ul className="divide-y divide-gray-100 dark:divide-gray-700">
                {keptFiles.map((f) => (
                  <li key={f.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                    <span className="min-w-0">
                      <span className="block truncate">{f.name}</span>
                      <span className={`text-xs ${muted}`}>{SOURCE_LABELS[f.source] || f.source}{f.size ? ` · ${fileSize(f.size)}` : ''}</span>
                    </span>
                    <span className="flex gap-1 shrink-0">
                      <button type="button" className={smallBtn} onClick={() => openFile(f)}>Open</button>
                      {editing && <RowActionButton variant="delete" label={`Remove ${f.name}`} onClick={() => setRemoved((r) => [...r, f.id])} />}
                    </span>
                  </li>
                ))}
                {[...uploads.map((f, i) => ({ key: `u${i}`, name: f.name, label: 'New upload', size: f.size, drop: () => setUploads((u) => u.filter((_, j) => j !== i)) })),
                  ...picked.map((f) => ({ key: `p${f.source_id}${f.path}`, name: f.name, label: `${SOURCE_LABELS[f.source]} · ${f.origin || ''}`, size: f.size, drop: () => togglePick(f) }))].map((f) => (
                  <li key={f.key} className="flex items-center justify-between gap-3 py-2 text-sm">
                    <span className="min-w-0">
                      <span className="block truncate">{f.name}</span>
                      <span className={`text-xs ${muted}`}>{f.label}{f.size ? ` · ${fileSize(f.size)}` : ''} · not saved yet</span>
                    </span>
                    <RowActionButton variant="delete" label={`Remove ${f.name}`} onClick={f.drop} />
                  </li>
                ))}
                {fileCount === 0 && <li className={`py-2 text-sm ${muted}`}>No files yet. Evidence needs at least one file before it can be published.</li>}
              </ul>
              {editing && (
                <div className="flex flex-wrap gap-2">
                  <label className={`${secondaryBtn} cursor-pointer`} data-help="exempt">
                    <Paperclip className="h-4 w-4" aria-hidden="true" /> Upload files
                    <input id="pe-ev-upload" type="file" multiple className="sr-only" onChange={(e) => { addUploads(e.target.files); e.target.value = '' }} />
                  </label>
                  <button type="button" className={secondaryBtn} onClick={openPicker}>Pick project photos and attachments</button>
                </div>
              )}
              {editing && pickable && (
                <div className="rounded-lg border border-gray-200 dark:border-gray-700 max-h-72 overflow-y-auto">
                  {pickable.length === 0 && <p className={`p-3 text-sm ${muted}`}>This project has no field photos or register attachments yet.</p>}
                  {pickable.map((f) => {
                    const on = picked.some((x) => x.source_id === f.source_id && x.path === f.path)
                    const already = keptFiles.some((x) => x.source_id === f.source_id && x.path === f.path)
                    return (
                      <label key={`${f.source}${f.source_id}${f.path}`} className="flex items-start gap-3 px-3 py-2 text-sm border-b border-gray-100 dark:border-gray-800 last:border-0" data-help="exempt">
                        <input type="checkbox" className="h-4 w-4 mt-0.5" checked={on || already} disabled={already} onChange={() => togglePick(f)} />
                        <span className="min-w-0">
                          <span className="block truncate">{f.name}</span>
                          <span className={`text-xs ${muted}`}>{SOURCE_LABELS[f.source]} · {f.origin || '—'} · {dates.when(f.added_at)}</span>
                        </span>
                      </label>
                    )
                  })}
                </div>
              )}
            </section>
          </FieldHelpScope>
        )}

        {editing && tab === 'details' && (
          <div className="flex gap-2">
            <button type="button" className={primaryBtn} disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>
            <button type="button" className={secondaryBtn} disabled={busy} onClick={cancel}>Cancel</button>
          </div>
        )}
      </div>
      {dialog}
      {modal}
    </div>
  )
}
