/**
 * v1372 — one donor report template (R5), a routed page (rule 65): <base>/create · <base>/:id · <base>/:id/edit.
 * Templates have no display ID or other unique name, so the id is in the address (rule 16.3 allows it).
 * The system template is read-only: Copy makes an organisation template from it.
 */
import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ArrowDown, ArrowUp } from 'lucide-react'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import { useUnsavedChangesGuard } from '@nidus/shared/context/UnsavedChangesContext'
import { useSuccessModal } from '@nidus/shared/hooks/useSuccessModal'
import * as api from '@nidus/shared/donorReporting/donorService.js'
import DetailAuditTabList from '../DetailAuditTabList.jsx'
import AuditDetailsPanel from '../AuditDetailsPanel.jsx'
import AuditCard from '../AuditCard.jsx'
import AuditField from '../AuditField.jsx'
import FieldLabelWithHelp from '../FieldLabelWithHelp.jsx'
import SelectField from '../SelectField.jsx'
import ExportRecordMenu from '../ExportRecordMenu.jsx'
import RowActionButton from '../RowActionButton.jsx'
import { useConfirmDialog } from '../ConfirmDialog.jsx'
import {
  BackButton, ErrorLine, ModuleOff, PageTitle, dangerBtn, inputClass, muted, panel, primaryBtn, secondaryBtn, smallBtn, useDates,
  useHelpSchema,
} from './common.jsx'

const EMPTY = {
  name: '', description: '', frequency: 6, dueDays: '',
  sections: [
    { key: 'summary', kind: 'summary', label: 'Summary', enabled: true },
    { key: 'results', kind: 'results', label: 'Results', enabled: true },
    { key: 'financial', kind: 'financial', label: 'Financial report', enabled: true },
  ],
}
const kindLabel = (k) => api.SECTION_KINDS.find((x) => x.value === k)?.label || k

export default function TemplatePage({ mode = 'view' }) {
  const { id } = useParams()
  const navigate = useNavigate()
  const { db, app } = useAppConfig()
  const schema = useHelpSchema()
  const dates = useDates(null)
  const { showSuccess, modal } = useSuccessModal()
  const { confirm, dialog } = useConfirmDialog()
  const creating = mode === 'create'
  const editing = mode === 'edit' || creating
  const [data, setData] = useState(creating ? { can_edit: true } : undefined)
  const [form, setForm] = useState(EMPTY)
  const [start, setStart] = useState(creating ? EMPTY : null)
  const [tab, setTab] = useState('details')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [moduleOff, setModuleOff] = useState(false)
  const base = api.templatesBase(app)

  const load = useCallback(async () => {
    if (creating) return
    setError('')
    try {
      const got = await api.getTemplate(db, id)
      const t = got.template
      const next = {
        name: t.name, description: t.description || '', frequency: t.frequency_months, dueDays: t.due_days ?? '',
        sections: (got.sections || []).map((s) => ({ ...s })),
      }
      setForm(next)
      setStart(next)
      setData(got)
    } catch (e) {
      if (e.reason === 'module_off') setModuleOff(true)
      else setError(e.message)
      setData((d) => (d === undefined ? null : d))
    }
  }, [db, id, creating])

  useEffect(() => {
    let cancelled = false
    Promise.resolve().then(() => { if (!cancelled) load() })
    return () => { cancelled = true }
  }, [load])

  const dirty = editing && start !== null && JSON.stringify(form) !== JSON.stringify(start)
  const { confirmDiscard } = useUnsavedChangesGuard(dirty, 'You have unsaved changes to this template.')

  const setSection = (i, patch) => setForm((f) => ({ ...f, sections: f.sections.map((s, j) => (j === i ? { ...s, ...patch } : s)) }))
  const move = (i, d) => setForm((f) => {
    const list = [...f.sections]
    const j = i + d
    if (j < 0 || j >= list.length) return f
    ;[list[i], list[j]] = [list[j], list[i]]
    return { ...f, sections: list }
  })
  const addSection = () => setForm((f) => ({
    ...f,
    sections: [...f.sections, { key: api.sectionKey('New section', f.sections.map((s) => s.key)), kind: 'narrative', label: 'New section', enabled: true }],
  }))

  const save = async () => {
    setError('')
    const problems = api.sectionProblems(form.sections)
    if (!form.name.trim()) problems.unshift('Enter a name.')
    if (problems.length) { setError(problems.join(' ')); return }
    setBusy(true)
    try {
      const res = await api.saveTemplate(db, creating ? null : id, {
        name: form.name.trim(),
        description: form.description.trim(),
        frequency_months: Number(form.frequency),
        due_days: form.dueDays === '' ? '' : Number(form.dueDays),
        sections: form.sections.map((s) => ({ key: s.key, kind: s.kind, label: s.label.trim(), enabled: s.enabled !== false })),
      })
      // Editing keeps this component mounted on the view route: reload what was saved.
      if (creating) setStart(form)
      else await load()
      showSuccess({ recordId: res.name, operation: creating ? 'created' : 'updated', message: 'The template is saved. New reports use it; started reports keep their sections.', onOk: () => navigate(`${base}/${res.id}`, { replace: true }) })
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const copy = async () => {
    setBusy(true)
    setError('')
    try {
      const res = await api.copyTemplate(db, id)
      showSuccess({ recordId: res.name, operation: 'created', message: 'A copy is made. Change its sections to suit your donors.', onOk: () => navigate(`${base}/${res.id}/edit`) })
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    const ok = await confirm({ title: `Delete ${form.name}?`, message: 'Grants using it must use another template first.', confirmLabel: 'Delete', danger: true })
    if (!ok) return
    setBusy(true)
    setError('')
    try {
      const res = await api.deleteTemplate(db, id)
      showSuccess({ recordId: res.name, operation: 'deleted', message: 'The template is deleted.', onOk: () => navigate(base, { replace: true }) })
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const cancel = () => {
    const go = () => navigate(-1)
    if (dirty) confirmDiscard(go)
    else go()
  }

  if (data === undefined && !moduleOff) return <div className={`p-8 ${muted}`}>Loading…</div>
  if (moduleOff) return <div className="px-4 py-6 max-w-3xl mx-auto"><BackButton /><ModuleOff /></div>
  if (!data) {
    return (
      <div className="px-4 py-6 max-w-3xl mx-auto">
        <BackButton />
        <ErrorLine message={error} />
        <p className={`text-sm ${muted}`}>This template could not be found.</p>
      </div>
    )
  }

  const t = data.template
  const helpKeys = ['name', 'description', 'frequency_months', 'due_days'].map((c) => `${schema}.donor_report_templates.${c}`)
    .concat(`${schema}.donor_report_template_sections.label`, `${schema}.donor_report_template_sections.kind`)
  const exportSections = [{
    title: 'Template',
    fields: [
      { key: 'name', label: 'Name', fact: true },
      { key: 'frequency', label: 'Report every (months)', fact: true },
      { key: 'due', label: 'Days to submit', fact: true },
      { key: 'description', label: 'Description' },
      { key: 'sections', label: 'Sections', table: { headers: ['#', 'Section', 'Type'], rows: form.sections.map((s, i) => [String(i + 1), s.label, kindLabel(s.kind)]) } },
    ],
  }]
  const exportRecord = t && {
    name: t.name, frequency: String(t.frequency_months), due: t.due_days ? String(t.due_days) : 'Organisation default',
    description: t.description || '', sections: form.sections.map((s) => s.label).join('\n'),
  }

  return (
    <div className="text-gray-900 dark:text-gray-100 px-4 py-6">
      <div className="max-w-3xl mx-auto space-y-4">
        <BackButton label="Back to templates" />
        <PageTitle title={creating ? 'New donor report template' : (editing ? `Edit ${t?.name}` : t?.name)} subtitle={t?.is_system ? 'System template — copy it to make your own.' : ''}>
          {!editing && data.can_edit && <button type="button" className={secondaryBtn} onClick={() => navigate('edit')}>Edit</button>}
          {!editing && data.can_copy && <button type="button" className={secondaryBtn} disabled={busy} onClick={copy}>Copy</button>}
          {!editing && data.can_edit && <button type="button" className={dangerBtn} disabled={busy} onClick={remove}>Delete</button>}
          {!editing && <ExportRecordMenu sections={exportSections} record={exportRecord} baseFilename={`Donor report template ${t?.name || ''}`.trim()} />}
        </PageTitle>
        <ErrorLine message={error} />
        <DetailAuditTabList activeTab={tab} onChange={setTab} detailsLabel="Template" />

        {tab === 'audit' && (t ? (
          <AuditDetailsPanel description="Who made or changed this template.">
            <AuditCard title="Identity">
              <AuditField label="Name" value={t.name} />
              <AuditField label="Copied from" value={t.copied_from || '—'} />
            </AuditCard>
            <AuditCard title="Classification">
              <AuditField label="Type" value={t.is_system ? 'System' : 'Organisation'} />
              <AuditField label="Grants using it" value={String(t.used_by ?? 0)} />
            </AuditCard>
            <AuditCard title="Record history">
              <AuditField label="Made by" value={t.created_by || (t.is_system ? 'System' : '—')} />
              <AuditField label="Made" value={dates.when(t.created_at)} />
              <AuditField label="Last changed by" value={t.updated_by || '—'} />
              <AuditField label="Last changed" value={dates.when(t.updated_at)} />
            </AuditCard>
          </AuditDetailsPanel>
        ) : <p className={`${panel} p-4 text-sm ${muted}`}>Audit details appear after this record is saved.</p>)}

        {tab === 'details' && (
          <FieldHelpScope helpKeys={helpKeys} formKey="donor-report-template">
            <fieldset disabled={!editing || busy} className={`${panel} p-4 grid gap-4 sm:grid-cols-2`}>
              <legend className="sr-only">Template</legend>
              <div className="sm:col-span-2">
                <FieldLabelWithHelp helpKey={`${schema}.donor_report_templates.name`} htmlFor="dt-name" className="block text-sm font-medium mb-1" required>Name</FieldLabelWithHelp>
                <input id="dt-name" className={inputClass} maxLength={120} value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
              </div>
              <div className="sm:col-span-2">
                <FieldLabelWithHelp helpKey={`${schema}.donor_report_templates.description`} htmlFor="dt-desc" className="block text-sm font-medium mb-1">Description</FieldLabelWithHelp>
                <textarea id="dt-desc" rows={2} maxLength={500} className={inputClass} value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} />
              </div>
              <div>
                <FieldLabelWithHelp helpKey={`${schema}.donor_report_templates.frequency_months`} htmlFor="dt-freq" className="block text-sm font-medium mb-1" required>Report every (months)</FieldLabelWithHelp>
                <input id="dt-freq" type="number" min={1} max={12} step={1} className={inputClass} value={form.frequency} onChange={(e) => setForm((f) => ({ ...f, frequency: e.target.value }))} />
              </div>
              <div>
                <FieldLabelWithHelp helpKey={`${schema}.donor_report_templates.due_days`} htmlFor="dt-due" className="block text-sm font-medium mb-1">Days to submit after the period ends</FieldLabelWithHelp>
                <input id="dt-due" type="number" min={1} max={120} step={1} placeholder="Organisation default" className={inputClass} value={form.dueDays} onChange={(e) => setForm((f) => ({ ...f, dueDays: e.target.value }))} />
              </div>
            </fieldset>

            <section className={`${panel} p-4 space-y-3 mt-4`} aria-label="Sections">
              <div className="flex items-center justify-between gap-2">
                <FieldLabelWithHelp helpKey={`${schema}.donor_report_template_sections.label`} htmlFor="dt-sec-0" className="text-sm font-semibold">Sections ({form.sections.length})</FieldLabelWithHelp>
                {editing && <button type="button" className={smallBtn} onClick={addSection}>Add section</button>}
              </div>
              <ol className="space-y-2">
                {form.sections.map((s, i) => (
                  <li key={s.key} className="flex flex-wrap items-center gap-2 rounded-lg border border-gray-200 dark:border-gray-700 p-2">
                    <span className={`w-6 text-sm ${muted}`}>{i + 1}.</span>
                    {editing ? (
                      <>
                        <input id={`dt-sec-${i}`} aria-label={`Section ${i + 1} name`} className={`${inputClass} flex-1 min-w-[10rem]`} maxLength={120} value={s.label} onChange={(e) => setSection(i, { label: e.target.value })} />
                        <div className="w-60">
                          <SelectField id={`dt-kind-${i}`} aria-label={`Section ${i + 1} type`} forceNative options={api.SECTION_KINDS} value={s.kind} onChange={(v) => setSection(i, { kind: v })} />
                        </div>
                        <button type="button" className={smallBtn} aria-label={`Move ${s.label} up`} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp className="h-3.5 w-3.5" aria-hidden="true" /></button>
                        <button type="button" className={smallBtn} aria-label={`Move ${s.label} down`} disabled={i === form.sections.length - 1} onClick={() => move(i, 1)}><ArrowDown className="h-3.5 w-3.5" aria-hidden="true" /></button>
                        <RowActionButton variant="delete" label={`Remove ${s.label}`} onClick={() => setForm((f) => ({ ...f, sections: f.sections.filter((_, j) => j !== i) }))} />
                      </>
                    ) : (
                      <span className="text-sm">{s.label} <span className={`text-xs ${muted}`}>· {kindLabel(s.kind)}</span></span>
                    )}
                  </li>
                ))}
              </ol>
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
