/**
 * v1373 — one cohort (T3), a routed page (rule 65): /cohorts/new?team=<id> · /cohorts/:ref · /cohorts/:ref/edit.
 * :ref is the cohort's display ID (rule 16.1); the id still works.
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
import RegionalDateInput from '../RegionalDateInput.jsx'
import ExportRecordMenu from '../ExportRecordMenu.jsx'
import { useConfirmDialog } from '../ConfirmDialog.jsx'
import {
  BackButton, ErrorLine, MiniTable, ModuleOff, PageTitle, Section, SeatChip, dangerBtn, inputClass, muted, panel, primaryBtn,
  secondaryBtn, useDates, useHelpSchema,
} from './common.jsx'

const EMPTY = { name: '', description: '', startDate: '', endDate: '', requiresConfirmation: false, seatIds: [], instructorIds: [] }

function Checks({ legend, items, chosen, onChange, empty }) {
  if (!items.length) return <p className={`text-sm ${muted}`}>{empty}</p>
  return (
    <fieldset>
      <legend className="text-sm font-medium mb-1">{legend}</legend>
      <div className="grid gap-1 sm:grid-cols-2">
        {items.map((i) => (
          <label data-help="exempt" key={i.value} className="inline-flex items-center gap-1.5 text-sm">
            <input type="checkbox" checked={chosen.includes(i.value)} onChange={(e) => onChange(e.target.checked ? [...chosen, i.value] : chosen.filter((x) => x !== i.value))} />
            {i.label}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

export default function CohortPage({ mode = 'view' }) {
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
  const [team, setTeam] = useState(null)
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
        const teamId = params.get('team')
        const got = teamId ? await api.getTeam(db, teamId) : null
        setTeam(got)
        setForm(EMPTY)
        setStart(EMPTY)
        setData(got ? { cohort: null, role: got.role, writable: got.team.writable, members: [], assignments: [] } : null)
        return
      }
      const got = await api.getCohort(db, ref)
      const c = got.cohort
      const next = {
        name: c.name, description: c.description || '', startDate: c.start_date || '', endDate: c.end_date || '',
        requiresConfirmation: !!c.requires_confirmation, seatIds: (got.members || []).map((m) => m.id), instructorIds: got.instructor_ids || [],
      }
      setForm(next)
      setStart(next)
      setData(got)
      // The seat and instructor choices come from the team (only needed while editing).
      if (mode === 'edit') setTeam(await api.getTeam(db, c.team_id))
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
  const { confirmDiscard } = useUnsavedChangesGuard(dirty, 'You have unsaved changes to this cohort.')
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }))

  const save = async () => {
    setError('')
    if (!form.name.trim()) { setError('Enter a name.'); return }
    if (form.startDate && form.endDate && form.endDate < form.startDate) { setError(api.REASON_TEXT.dates_invalid); return }
    setBusy(true)
    try {
      const teamId = creating ? team?.team?.id : data.cohort.team_id
      const payload = {
        name: form.name.trim(), description: form.description.trim(), start_date: form.startDate || '', end_date: form.endDate || '',
        requires_confirmation: form.requiresConfirmation, seat_ids: form.seatIds,
      }
      if ((creating ? team?.role : data.role) === 'owner') payload.instructor_ids = form.instructorIds
      const res = await api.saveCohort(db, teamId, creating ? null : data.cohort.id, payload)
      setStart(form)
      const key = res.reference || res.id
      showSuccess({
        recordId: res.reference || form.name.trim(), operation: creating ? 'created' : 'updated', message: 'The cohort is saved.',
        onOk: () => navigate(api.cohortPath(key), { replace: true }),
      })
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    const ok = await confirm({ title: `Delete ${form.name}?`, message: 'Its assignments are deleted too. Learners keep their seats and results.', confirmLabel: 'Delete', danger: true })
    if (!ok) return
    setBusy(true)
    try {
      await api.deleteCohort(db, data.cohort.id)
      showSuccess({ recordId: data.cohort.reference || form.name, operation: 'deleted', message: 'The cohort is deleted.', onOk: () => navigate(api.teamPath('cohorts'), { replace: true }) })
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
        <p className={`text-sm ${muted}`}>This cohort could not be found.</p>
      </div>
    )
  }

  const c = data.cohort
  const canEdit = !!data.writable
  const owner = (creating ? team?.role : data.role) === 'owner'
  const seatItems = (team?.seats || []).filter((s) => s.status !== 'revoked').map((s) => ({ value: s.id, label: `${s.name} (${s.email})` }))
  const instructorItems = (team?.instructor_candidates || []).map((i) => ({ value: i.id, label: i.name }))
  const helpKeys = ['name', 'description', 'start_date', 'end_date', 'requires_confirmation'].map((k) => `${schema}.training_cohorts.${k}`)
  const exportSections = [{
    title: 'Cohort',
    fields: [
      { key: 'reference', label: 'Reference', fact: true },
      { key: 'name', label: 'Name', fact: true },
      { key: 'start', label: 'Starts', fact: true },
      { key: 'end', label: 'Ends', fact: true },
      { key: 'confirm', label: 'Instructor confirms certificates', fact: true },
      { key: 'instructors', label: 'Instructors', fact: true },
      { key: 'description', label: 'Description' },
      { key: 'members', label: 'Learners', table: { headers: ['Learner', 'Email', 'Seat', 'Assignments done'], rows: (data.members || []).map((m) => [m.name, m.email, api.SEAT_STATUS[m.status] || m.status, String(m.assignments_done ?? 0)]) } },
      { key: 'assignments', label: 'Assignments', table: { headers: ['Assignment', 'Type', 'Due'], rows: (data.assignments || []).map((a) => [a.title, api.KIND_LABELS[a.kind] || a.kind, dates.date(a.due_date)]) } },
    ],
  }]
  const exportRecord = c && {
    reference: c.reference || '—', name: c.name, start: dates.date(c.start_date), end: dates.date(c.end_date),
    confirm: c.requires_confirmation ? 'Yes' : 'No', instructors: (data.instructors || []).join(', ') || '—', description: c.description || '',
    members: (data.members || []).map((m) => m.name).join('\n'), assignments: (data.assignments || []).map((a) => a.title).join('\n'),
  }

  return (
    <div className="text-gray-900 dark:text-gray-100 px-4 py-6">
      <div className="max-w-4xl mx-auto space-y-4">
        <BackButton label="Back to training team" />
        <PageTitle title={creating ? 'New cohort' : (editing ? `Edit ${c?.name}` : c?.name)} subtitle={c?.reference || ''}>
          {!editing && canEdit && <button type="button" className={secondaryBtn} onClick={() => navigate('edit')}>Edit</button>}
          {!editing && canEdit && <Link to={api.assignmentCreatePath(c.reference || c.id)} className={secondaryBtn}>New assignment</Link>}
          {!editing && canEdit && <button type="button" className={dangerBtn} disabled={busy} onClick={remove}>Delete</button>}
          {!editing && <ExportRecordMenu sections={exportSections} record={exportRecord} baseFilename={`Cohort ${c?.reference || c?.name || ''}`.trim()} />}
        </PageTitle>
        <ErrorLine message={error} />
        <DetailAuditTabList activeTab={tab} onChange={setTab} detailsLabel="Cohort" />

        {tab === 'audit' && (c ? (
          <AuditDetailsPanel description="Who made or changed this cohort.">
            <AuditCard title="Identity">
              <AuditField label="Reference" value={c.reference || '—'} />
              <AuditField label="Name" value={c.name} />
            </AuditCard>
            <AuditCard title="Classification">
              <AuditField label="Learners" value={String((data.members || []).length)} />
              <AuditField label="Instructor confirms certificates" value={c.requires_confirmation ? 'Yes' : 'No'} />
            </AuditCard>
            <AuditCard title="Record history">
              <AuditField label="Made by" value={c.created_by_name || '—'} />
              <AuditField label="Made" value={dates.when(c.created_at)} />
              <AuditField label="Last changed by" value={c.updated_by_name || '—'} />
              <AuditField label="Last changed" value={dates.when(c.updated_at)} />
            </AuditCard>
          </AuditDetailsPanel>
        ) : <p className={`${panel} p-4 text-sm ${muted}`}>Audit details appear after this record is saved.</p>)}

        {tab === 'details' && (
          <FieldHelpScope helpKeys={helpKeys} formKey="training-cohort">
            <fieldset disabled={!editing || busy} className={`${panel} p-4 grid gap-4 sm:grid-cols-2`}>
              <legend className="sr-only">Cohort</legend>
              <div className="sm:col-span-2">
                <FieldLabelWithHelp helpKey={`${schema}.training_cohorts.name`} htmlFor="tc-name" className="block text-sm font-medium mb-1" required>Name</FieldLabelWithHelp>
                <input id="tc-name" className={inputClass} maxLength={120} value={form.name} onChange={(e) => set('name')(e.target.value)} />
              </div>
              <div className="sm:col-span-2">
                <FieldLabelWithHelp helpKey={`${schema}.training_cohorts.description`} htmlFor="tc-desc" className="block text-sm font-medium mb-1">Description</FieldLabelWithHelp>
                <textarea id="tc-desc" rows={2} maxLength={1000} className={inputClass} value={form.description} onChange={(e) => set('description')(e.target.value)} />
              </div>
              <div>
                <FieldLabelWithHelp helpKey={`${schema}.training_cohorts.start_date`} htmlFor="tc-start" className="block text-sm font-medium mb-1">Starts</FieldLabelWithHelp>
                <RegionalDateInput id="tc-start" value={form.startDate} onChange={set('startDate')} disabled={!editing || busy} />
              </div>
              <div>
                <FieldLabelWithHelp helpKey={`${schema}.training_cohorts.end_date`} htmlFor="tc-end" className="block text-sm font-medium mb-1">Ends</FieldLabelWithHelp>
                <RegionalDateInput id="tc-end" value={form.endDate} onChange={set('endDate')} min={form.startDate || undefined} disabled={!editing || busy} />
              </div>
              <div className="sm:col-span-2 flex items-center gap-2">
                <input id="tc-confirm" type="checkbox" checked={form.requiresConfirmation} onChange={(e) => set('requiresConfirmation')(e.target.checked)} />
                <FieldLabelWithHelp helpKey={`${schema}.training_cohorts.requires_confirmation`} htmlFor="tc-confirm" className="text-sm">An instructor confirms each certificate before it is issued</FieldLabelWithHelp>
              </div>
              {editing && (
                <div className="sm:col-span-2 space-y-3">
                  <Checks legend="Learners" items={seatItems} chosen={form.seatIds} onChange={set('seatIds')} empty="Invite learners on the Seats tab first." />
                  {owner && <Checks legend="Instructors" items={instructorItems} chosen={form.instructorIds} onChange={set('instructorIds')} empty="No instructors yet. You can manage every cohort yourself." />}
                </div>
              )}
            </fieldset>
          </FieldHelpScope>
        )}

        {tab === 'details' && !editing && (
          <>
            <Section title={`Learners (${(data.members || []).length})`}>
              <MiniTable
                headers={['Learner', 'Email', 'Seat', 'Assignments done']}
                numeric={[3]}
                empty="No learners in this cohort yet."
                rows={(data.members || []).map((m) => [
                  <Link key="n" to={api.learnerPath(m.id)} className="text-blue-600 dark:text-blue-400 hover:underline">{m.name}</Link>,
                  m.email, <SeatChip key="s" status={m.status} />, `${m.assignments_done ?? 0} of ${(data.assignments || []).length}`,
                ])}
              />
            </Section>
            <Section title={`Assignments (${(data.assignments || []).length})`}>
              <MiniTable
                headers={['Assignment', 'Type', 'Due']}
                empty="No assignments yet."
                rows={(data.assignments || []).map((a) => [
                  <Link key="t" to={api.assignmentPath(a.reference || a.id)} className="text-blue-600 dark:text-blue-400 hover:underline">{a.title}</Link>,
                  api.KIND_LABELS[a.kind] || a.kind, dates.date(a.due_date),
                ])}
              />
            </Section>
            <p className={`text-sm ${muted}`}>Instructors: {(data.instructors || []).join(', ') || 'only the team owner'}</p>
          </>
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
