/**
 * v1373 — one assignment (T5), a routed page (rule 65): /assignments/new[?cohort=<ref>] · /assignments/:ref · /:ref/edit.
 * :ref is the assignment's display ID (rule 16.1); the id still works. Learners of the cohort are told when it is set
 * and reminded before and after the due date (background job sim_training.remind).
 */
import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import { useUnsavedChangesGuard } from '@nidus/shared/context/UnsavedChangesContext'
import { useSuccessModal } from '@nidus/shared/hooks/useSuccessModal'
import * as api from '@nidus/shared/simTraining/trainingService.js'
import DetailAuditTabList from '../DetailAuditTabList.jsx'
import AuditDetailsPanel from '../AuditDetailsPanel.jsx'
import AuditCard from '../AuditCard.jsx'
import AuditField from '../AuditField.jsx'
import FieldLabelWithHelp from '../FieldLabelWithHelp.jsx'
import SelectField from '../SelectField.jsx'
import RegionalDateInput from '../RegionalDateInput.jsx'
import ExportRecordMenu from '../ExportRecordMenu.jsx'
import { useConfirmDialog } from '../ConfirmDialog.jsx'
import {
  AssignmentChip, BackButton, ErrorLine, MiniTable, ModuleOff, PageTitle, Section, dangerBtn, inputClass, muted, panel,
  primaryBtn, secondaryBtn, useDates, useHelpSchema,
} from './common.jsx'

const EMPTY = { cohortId: '', title: '', instructions: '', kind: 'scenario', pathId: '', scenarioId: '', roleId: '', dueDate: '', passMark: '' }
const KIND_OPTIONS = [{ value: 'scenario', label: 'Scenario' }, { value: 'path', label: 'Learning path' }]

function progressText(l) {
  if (l.status === 'not_joined') return '—'
  if (l.total != null) return `${l.progress ?? 0} of ${l.total} modules`
  return l.best_score == null ? 'No finished run yet' : `Best ${api.scoreText(l.best_score)} (pass ${l.pass_mark}%)`
}

export default function AssignmentPage({ mode = 'view' }) {
  const { ref } = useParams()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const { db } = useAppConfig()
  const schema = useHelpSchema()
  const dates = useDates(null)
  const { showSuccess, modal } = useSuccessModal()
  const { confirm, dialog } = useConfirmDialog()
  const creating = mode === 'create'
  const editing = mode === 'edit' || creating
  const [data, setData] = useState(undefined)
  const [options, setOptions] = useState({ paths: [], scenarios: [], roles: [], cohorts: [] })
  const [form, setForm] = useState(EMPTY)
  const [start, setStart] = useState(null)
  const [tab, setTab] = useState('details')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [moduleOff, setModuleOff] = useState(false)

  const load = useCallback(async () => {
    setError('')
    try {
      if (creating) {
        // The cohort list comes from the cohort's team (or the first team I manage).
        const cohortRef = params.get('cohort')
        const [opts, cohort, mine] = await Promise.all([
          api.getAssignmentOptions(db),
          cohortRef ? api.getCohort(db, cohortRef) : Promise.resolve(null),
          cohortRef ? Promise.resolve(null) : api.getMyTeams(db),
        ])
        const teamId = cohort?.cohort?.team_id || params.get('team') || mine?.teams?.[0]?.id
        const team = teamId ? await api.getTeam(db, teamId) : null
        setOptions({ ...opts, cohorts: (team?.cohorts || []).map((c) => ({ value: c.id, label: c.name })) })
        const next = { ...EMPTY, cohortId: cohort?.cohort?.id || '' }
        setForm(next)
        setStart(next)
        setData(team ? { assignment: null, writable: team.team.writable, learners: [] } : null)
        return
      }
      const [got, opts] = await Promise.all([api.getAssignment(db, ref), mode === 'edit' ? api.getAssignmentOptions(db) : Promise.resolve(null)])
      const a = got.assignment
      const next = {
        cohortId: a.cohort_id, title: a.title, instructions: a.instructions || '', kind: a.kind, pathId: a.path_id || '',
        scenarioId: a.scenario_id || '', roleId: a.role_id || '', dueDate: a.due_date || '', passMark: a.pass_mark ?? '',
      }
      if (opts) setOptions({ ...opts, cohorts: [{ value: a.cohort_id, label: a.cohort_name }] })
      setForm(next)
      setStart(next)
      setData(got)
    } catch (e) {
      if (e.reason === 'module_off') setModuleOff(true)
      else setError(e.message)
      setData((d) => (d === undefined ? null : d))
    }
  }, [db, ref, creating, mode, params])

  useEffect(() => {
    let cancelled = false
    Promise.resolve().then(() => { if (!cancelled) load() })
    return () => { cancelled = true }
  }, [load])

  const dirty = editing && start !== null && JSON.stringify(form) !== JSON.stringify(start)
  const { confirmDiscard } = useUnsavedChangesGuard(dirty, 'You have unsaved changes to this assignment.')
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }))

  const save = async () => {
    setError('')
    if (!form.cohortId) { setError('Choose a cohort.'); return }
    if (!form.title.trim()) { setError('Enter a title.'); return }
    if (form.kind === 'path' && !form.pathId) { setError('Choose a learning path.'); return }
    if (form.kind === 'scenario' && !form.scenarioId) { setError('Choose a scenario.'); return }
    setBusy(true)
    try {
      const res = await api.saveAssignment(db, creating ? null : data.assignment.id, {
        cohort_id: form.cohortId, title: form.title.trim(), instructions: form.instructions.trim(), kind: form.kind,
        path_id: form.pathId, scenario_id: form.scenarioId, role_id: form.roleId, due_date: form.dueDate || '',
        pass_mark: form.passMark === '' ? '' : String(form.passMark),
      })
      setStart(form)
      showSuccess({
        recordId: res.reference || form.title.trim(), operation: creating ? 'created' : 'updated',
        message: creating ? 'The assignment is set and the cohort\'s learners are told.' : 'The assignment is saved.',
        onOk: () => navigate(api.assignmentPath(res.reference || res.id), { replace: true }),
      })
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    const ok = await confirm({ title: `Delete ${form.title}?`, message: 'Learners stop seeing it. Their practice results stay.', confirmLabel: 'Delete', danger: true })
    if (!ok) return
    setBusy(true)
    try {
      await api.deleteAssignment(db, data.assignment.id)
      showSuccess({ recordId: data.assignment.reference || form.title, operation: 'deleted', message: 'The assignment is deleted.', onOk: () => navigate(api.teamPath('assignments'), { replace: true }) })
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
        <p className={`text-sm ${muted}`}>{creating ? 'Make a cohort on a training team first.' : 'This assignment could not be found.'}</p>
      </div>
    )
  }

  const a = data.assignment
  const canEdit = !!data.writable
  const helpKeys = ['cohort_id', 'title', 'instructions', 'kind', 'path_id', 'scenario_id', 'role_id', 'due_date', 'pass_mark']
    .map((k) => `${schema}.training_assignments.${k}`)
  const itemName = a ? (a.path_title || a.scenario_name || '—') : ''
  const exportSections = [{
    title: 'Assignment',
    fields: [
      { key: 'reference', label: 'Reference', fact: true },
      { key: 'title', label: 'Title', fact: true },
      { key: 'cohort', label: 'Cohort', fact: true },
      { key: 'kind', label: 'Type', fact: true },
      { key: 'item', label: 'Path or scenario', fact: true },
      { key: 'due', label: 'Due', fact: true },
      { key: 'pass', label: 'Pass mark', fact: true },
      { key: 'instructions', label: 'Instructions' },
      { key: 'learners', label: 'Learners', table: { headers: ['Learner', 'Status', 'Progress', 'Done'], rows: (data.learners || []).map((l) => [l.name, api.ASSIGNMENT_STATUS[l.status] || l.status, progressText(l), dates.date(l.done_at)]) } },
    ],
  }]
  const exportRecord = a && {
    reference: a.reference || '—', title: a.title, cohort: a.cohort_name || '—', kind: api.KIND_LABELS[a.kind] || a.kind, item: itemName,
    due: dates.date(a.due_date), pass: a.pass_mark ? `${a.pass_mark}%` : '—', instructions: a.instructions || '',
    learners: (data.learners || []).map((l) => `${l.name}: ${api.ASSIGNMENT_STATUS[l.status] || l.status}`).join('\n'),
  }
  const pathOptions = options.paths.map((p) => ({ value: p.id, label: p.role ? `${p.title} (${api.roleLabel(p.role)})` : p.title }))
  const scenarioOptions = options.scenarios.map((s) => ({ value: s.id, label: s.name }))
  const roleOptions = [{ value: '', label: 'Any role' }, ...options.roles.map((r) => ({ value: r, label: api.roleLabel(r) }))]

  return (
    <div className="text-gray-900 dark:text-gray-100 px-4 py-6">
      <div className="max-w-4xl mx-auto space-y-4">
        <BackButton label="Back" />
        <PageTitle title={creating ? 'New assignment' : (editing ? `Edit ${a?.title}` : a?.title)} subtitle={a ? [a.reference, a.cohort_name].filter(Boolean).join(' · ') : ''}>
          {!editing && canEdit && <button type="button" className={secondaryBtn} onClick={() => navigate('edit')}>Edit</button>}
          {!editing && canEdit && <button type="button" className={dangerBtn} disabled={busy} onClick={remove}>Delete</button>}
          {!editing && <ExportRecordMenu sections={exportSections} record={exportRecord} baseFilename={`Assignment ${a?.reference || a?.title || ''}`.trim()} />}
        </PageTitle>
        <ErrorLine message={error} />
        <DetailAuditTabList activeTab={tab} onChange={setTab} detailsLabel="Assignment" />

        {tab === 'audit' && (a ? (
          <AuditDetailsPanel description="Who set or changed this assignment.">
            <AuditCard title="Identity">
              <AuditField label="Reference" value={a.reference || '—'} />
              <AuditField label="Title" value={a.title} />
            </AuditCard>
            <AuditCard title="Classification">
              <AuditField label="Cohort" value={a.cohort_name || '—'} />
              <AuditField label="Type" value={api.KIND_LABELS[a.kind] || a.kind} />
            </AuditCard>
            <AuditCard title="Record history">
              <AuditField label="Set by" value={a.created_by_name || '—'} />
              <AuditField label="Set" value={dates.when(a.created_at)} />
              <AuditField label="Last changed by" value={a.updated_by_name || '—'} />
              <AuditField label="Last changed" value={dates.when(a.updated_at)} />
            </AuditCard>
          </AuditDetailsPanel>
        ) : <p className={`${panel} p-4 text-sm ${muted}`}>Audit details appear after this record is saved.</p>)}

        {tab === 'details' && (
          <FieldHelpScope helpKeys={helpKeys} formKey="training-assignment">
            {editing ? (
              <fieldset disabled={busy} className={`${panel} p-4 grid gap-4 sm:grid-cols-2`}>
                <legend className="sr-only">Assignment</legend>
                <div>
                  <FieldLabelWithHelp helpKey={`${schema}.training_assignments.cohort_id`} htmlFor="ta-cohort" className="block text-sm font-medium mb-1" required listOptions={false}>Cohort</FieldLabelWithHelp>
                  <SelectField id="ta-cohort" options={[{ value: '', label: 'Choose…' }, ...options.cohorts]} value={form.cohortId} onChange={set('cohortId')} disabled={!creating} />
                </div>
                <div>
                  <FieldLabelWithHelp helpKey={`${schema}.training_assignments.kind`} htmlFor="ta-kind" className="block text-sm font-medium mb-1" required>Type</FieldLabelWithHelp>
                  <SelectField id="ta-kind" forceNative options={KIND_OPTIONS} value={form.kind} onChange={set('kind')} />
                </div>
                <div className="sm:col-span-2">
                  <FieldLabelWithHelp helpKey={`${schema}.training_assignments.title`} htmlFor="ta-title" className="block text-sm font-medium mb-1" required>Title</FieldLabelWithHelp>
                  <input id="ta-title" className={inputClass} maxLength={160} value={form.title} onChange={(e) => set('title')(e.target.value)} />
                </div>
                {form.kind === 'path' ? (
                  <div className="sm:col-span-2">
                    <FieldLabelWithHelp helpKey={`${schema}.training_assignments.path_id`} htmlFor="ta-path" className="block text-sm font-medium mb-1" required listOptions={false}>Learning path</FieldLabelWithHelp>
                    <SelectField id="ta-path" forceSearchable options={pathOptions} value={form.pathId} onChange={set('pathId')} placeholder="Choose a learning path…" />
                  </div>
                ) : (
                  <>
                    <div className="sm:col-span-2">
                      <FieldLabelWithHelp helpKey={`${schema}.training_assignments.scenario_id`} htmlFor="ta-scenario" className="block text-sm font-medium mb-1" required listOptions={false}>Scenario</FieldLabelWithHelp>
                      <SelectField id="ta-scenario" forceSearchable options={scenarioOptions} value={form.scenarioId} onChange={set('scenarioId')} placeholder="Choose a scenario…" />
                    </div>
                    <div>
                      <FieldLabelWithHelp helpKey={`${schema}.training_assignments.role_id`} htmlFor="ta-role" className="block text-sm font-medium mb-1">Role to play</FieldLabelWithHelp>
                      <SelectField id="ta-role" options={roleOptions} value={form.roleId} onChange={set('roleId')} />
                    </div>
                    <div>
                      <FieldLabelWithHelp helpKey={`${schema}.training_assignments.pass_mark`} htmlFor="ta-pass" className="block text-sm font-medium mb-1">Pass mark (%)</FieldLabelWithHelp>
                      <input id="ta-pass" type="number" min={1} max={100} step={1} placeholder="System default" className={inputClass} value={form.passMark} onChange={(e) => set('passMark')(e.target.value)} />
                    </div>
                  </>
                )}
                <div>
                  <FieldLabelWithHelp helpKey={`${schema}.training_assignments.due_date`} htmlFor="ta-due" className="block text-sm font-medium mb-1">Due</FieldLabelWithHelp>
                  <RegionalDateInput id="ta-due" value={form.dueDate} onChange={set('dueDate')} disabled={busy} />
                </div>
                <div className="sm:col-span-2">
                  <FieldLabelWithHelp helpKey={`${schema}.training_assignments.instructions`} htmlFor="ta-instr" className="block text-sm font-medium mb-1">Instructions</FieldLabelWithHelp>
                  <textarea id="ta-instr" rows={4} maxLength={2000} className={inputClass} value={form.instructions} onChange={(e) => set('instructions')(e.target.value)} />
                </div>
              </fieldset>
            ) : (
              <div className={`${panel} p-4 grid gap-3 sm:grid-cols-2 text-sm`}>
                <div><span className={muted}>Cohort</span><div>{a.cohort_reference ? <Link to={api.cohortPath(a.cohort_reference)} className="text-blue-600 dark:text-blue-400 hover:underline">{a.cohort_name}</Link> : a.cohort_name}</div></div>
                <div><span className={muted}>Type</span><div>{api.KIND_LABELS[a.kind] || a.kind}</div></div>
                <div><span className={muted}>{a.kind === 'path' ? 'Learning path' : 'Scenario'}</span><div>{itemName}</div></div>
                <div><span className={muted}>Due</span><div>{dates.date(a.due_date)}</div></div>
                {a.kind === 'scenario' && <div><span className={muted}>Role to play</span><div>{a.role_id ? api.roleLabel(a.role_id) : 'Any role'}</div></div>}
                {a.kind === 'scenario' && <div><span className={muted}>Pass mark</span><div>{a.pass_mark ? `${a.pass_mark}%` : 'System default'}</div></div>}
                <div className="sm:col-span-2"><span className={muted}>Instructions</span><div className="whitespace-pre-wrap">{a.instructions || '—'}</div></div>
              </div>
            )}
          </FieldHelpScope>
        )}

        {tab === 'details' && !editing && (
          <Section title={`Learners (${(data.learners || []).length})`}>
            <MiniTable
              headers={['Learner', 'Status', 'Progress', 'Done']}
              empty="No learners in this cohort yet."
              rows={(data.learners || []).map((l) => [
                <Link key="n" to={api.learnerPath(l.seat_id)} className="text-blue-600 dark:text-blue-400 hover:underline">{l.name}</Link>,
                <AssignmentChip key="s" status={l.status} />, progressText(l), dates.date(l.done_at),
              ])}
            />
          </Section>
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
