/**
 * Practice benefit — create / view / edit on its own routed page (rule 65), v1368.
 * Routes: /simulator/benefits/create · /simulator/benefits/:id · /simulator/benefits/:id/edit
 * (:id is the benefit code, e.g. SBEN-0001, or the UUID — rule 16.1).
 * Field help (rule 76, sim.practice_benefits.* keys aliased to the Platform rows, SQL v1708), regional date input
 * (rule 79), amount shorthand (rule 36), Audit tab (rule 63.1), unsaved-changes guard (rule 52), success modal (rule 16),
 * record export (rule 38).
 */
import { useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, TrendingUp } from 'lucide-react'
import { RowActionButton } from '@nidus/ui'
import DetailAuditTabList from '@nidus/ui/DetailAuditTabList'
import AuditDetailsPanel from '@nidus/ui/AuditDetailsPanel'
import AuditCard from '@nidus/ui/AuditCard'
import AuditField from '@nidus/ui/AuditField'
import AuditTimestampPair from '@nidus/ui/AuditTimestampPair'
import FieldLabelWithHelp from '@nidus/ui/FieldLabelWithHelp'
import RegionalDateInput from '@nidus/ui/RegionalDateInput'
import SelectField from '@nidus/ui/SelectField'
import SmartAmountInput from '@nidus/ui/SmartAmountInput'
import ExportRecordMenu from '@nidus/ui/ExportRecordMenu'
import { useConfirmDialog } from '@nidus/ui/ConfirmDialog'
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import { useUnsavedChangesGuard } from '@nidus/shared/context/UnsavedChangesContext'
import { useSuccessModal } from '@nidus/shared/hooks/useSuccessModal'
import { useRegionalFormatSettings } from '@nidus/shared/hooks/useRegionalFormatSettings'
import { formatRegionalDate, formatRegionalNumber } from '@nidus/shared/utils/formatRegionalSettings'
import { resolveAuditUserLabels } from '@nidus/shared/utils/auditDisplayUtils'
import { simDb } from '../../services/supabase/supabaseClient'
import {
  CATEGORY_OPTIONS,
  FREQUENCY_OPTIONS,
  PRACTICE_BENEFIT_FIELDS,
  STATUS_OPTIONS,
  TYPE_OPTIONS,
  createPracticeBenefit,
  deletePracticeBenefit,
  emptyPracticeBenefit,
  getPracticeBenefit,
  listPracticeProjects,
  updatePracticeBenefit,
  validatePracticeBenefit,
} from '../../services/sim/practiceBenefitRecordsService'

const HELP = (f) => `sim.practice_benefits.${f}`
const HELP_KEYS = [
  'practice_project_id', 'benefit_name', 'benefit_description', 'benefit_category', 'benefit_type', 'measurement_unit',
  'baseline_value', 'target_value', 'benefit_status', 'tracking_frequency', 'expected_realization_date',
].map(HELP)
const inputClass = 'w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-gray-900 dark:text-gray-100'
const labelOf = (options, v) => options.find((o) => o.value === v)?.label || (v ? String(v).replace(/_/g, ' ') : '—')

function pick(row) {
  const out = emptyPracticeBenefit()
  for (const k of [...PRACTICE_BENEFIT_FIELDS]) out[k] = row?.[k] ?? out[k] ?? ''
  if (out.baseline_value === '') out.baseline_value = null
  if (out.target_value === '') out.target_value = null
  return out
}

function Fact({ label, children }) {
  return (
    <div className="py-2 border-b border-gray-100 dark:border-gray-800 grid grid-cols-3 gap-2 text-sm">
      <dt className="text-gray-500 dark:text-gray-400">{label}</dt>
      <dd className="col-span-2 text-gray-900 dark:text-gray-100 whitespace-pre-wrap">{children || children === 0 ? children : '—'}</dd>
    </div>
  )
}

export default function PracticeBenefitFormPage() {
  const { id } = useParams()
  const location = useLocation()
  const navigate = useNavigate()
  const mode = !id ? 'create' : location.pathname.endsWith('/edit') ? 'edit' : 'view'
  const fmt = useRegionalFormatSettings(null)
  const { showSuccess, modal } = useSuccessModal()
  const { confirm, dialog } = useConfirmDialog()
  const [projects, setProjects] = useState([])
  const [record, setRecord] = useState(null)
  const [form, setForm] = useState(emptyPracticeBenefit())
  const [snapshot, setSnapshot] = useState(JSON.stringify(emptyPracticeBenefit()))
  const [userLabels, setUserLabels] = useState({})
  const [tab, setTab] = useState('details')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const dirty = mode !== 'view' && JSON.stringify(form) !== snapshot
  const { confirmDiscard } = useUnsavedChangesGuard(dirty) || {}

  useEffect(() => {
    // Create, view and edit are separate routes, so the page mounts afresh for each; no reset needed here.
    let cancelled = false
    const projectsP = listPracticeProjects()
    const recordP = id ? getPracticeBenefit(id) : Promise.resolve(null)
    Promise.all([projectsP, recordP])
      .then(async ([ps, rec]) => {
        if (cancelled) return
        setProjects(ps)
        if (id && !rec) {
          setError('This practice benefit was not found, or you cannot see it.')
          return
        }
        const initial = rec ? pick(rec) : emptyPracticeBenefit(ps.length === 1 ? ps[0].id : '')
        setRecord(rec)
        setForm(initial)
        setSnapshot(JSON.stringify(initial))
        setError('')
        if (rec) {
          const labels = await resolveAuditUserLabels(simDb, [rec.created_by, rec.updated_by, rec.owner_user_id])
          if (!cancelled) setUserLabels(labels || {})
        }
      })
      .catch((e) => { if (!cancelled) setError(e.message) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [id])

  const projectOptions = useMemo(
    () => projects.map((p) => ({ value: p.id, label: `${p.project_name}${p.practice_code || p.project_code ? ` (${p.practice_code || p.project_code})` : ''}` })),
    [projects],
  )
  const ref = record?.benefit_code || record?.id || id
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }))
  const problem = validatePracticeBenefit(form)
  const num = (v) => (v === null || v === undefined || v === '' ? '' : formatRegionalNumber(Number(v), fmt))
  const date = (v) => (v ? formatRegionalDate(v, fmt) : '')

  const save = async () => {
    if (problem) {
      setError(problem)
      return
    }
    setSaving(true)
    setError('')
    try {
      const saved = mode === 'create' ? await createPracticeBenefit(form) : await updatePracticeBenefit(record.id, form)
      const code = saved?.benefit_code || saved?.id
      setSnapshot(JSON.stringify(form))
      showSuccess({
        recordId: code,
        operation: mode === 'create' ? 'created' : 'updated',
        message: mode === 'create' ? 'The practice benefit is added to the register.' : 'The practice benefit is updated.',
        onOk: () => navigate(`/simulator/benefits/${encodeURIComponent(code)}`, { replace: true }),
      })
    } catch (e) {
      setError(e.message)
    } finally {
      setSaving(false)
    }
  }

  const remove = async () => {
    const ok = await confirm({
      title: 'Delete this practice benefit?',
      message: `"${record.benefit_name}" will be removed from the register.`,
      confirmLabel: 'Delete',
      danger: true,
    })
    if (!ok) return
    try {
      await deletePracticeBenefit(record.id)
      showSuccess({
        recordId: ref,
        operation: 'deleted',
        message: 'The practice benefit is deleted.',
        onOk: () => navigate('/simulator/benefits/register', { replace: true }),
      })
    } catch (e) {
      setError(e.message)
    }
  }

  const cancel = () => {
    const go = () => navigate(-1)
    if (confirmDiscard) confirmDiscard(go)
    else go()
  }

  const projectName = record?.practice_projects?.project_name
  const exportSections = [
    {
      title: 'Practice benefit',
      fields: [
        { key: 'code', label: 'ID', fact: true },
        { key: 'name', label: 'Benefit', fact: true },
        { key: 'project', label: 'Practice project', fact: true },
        { key: 'category', label: 'Category', fact: true },
        { key: 'type', label: 'Type', fact: true },
        { key: 'unit', label: 'Unit', fact: true },
        { key: 'baseline', label: 'Baseline', fact: true },
        { key: 'target', label: 'Target', fact: true },
        { key: 'current', label: 'Current value', fact: true },
        { key: 'frequency', label: 'Measure', fact: true },
        { key: 'expected', label: 'Expected by', fact: true },
        { key: 'status', label: 'Status', fact: true },
        { key: 'description', label: 'Description' },
      ],
    },
  ]
  const exportRecord = record ? {
    code: ref,
    name: record.benefit_name,
    project: projectName,
    category: labelOf(CATEGORY_OPTIONS, record.benefit_category),
    type: labelOf(TYPE_OPTIONS, record.benefit_type),
    unit: record.measurement_unit,
    baseline: num(record.baseline_value),
    target: num(record.target_value),
    current: num(record.current_value),
    frequency: labelOf(FREQUENCY_OPTIONS, record.tracking_frequency),
    expected: date(record.expected_realization_date),
    status: labelOf(STATUS_OPTIONS, record.benefit_status),
    description: record.benefit_description,
  } : null

  const title = mode === 'create' ? 'New practice benefit' : mode === 'edit' ? 'Edit practice benefit' : record?.benefit_name || 'Practice benefit'

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900 text-gray-900 dark:text-gray-100">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 space-y-4">
        <button
          type="button"
          onClick={() => (mode === 'view' ? navigate(-1) : cancel())}
          className="text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white mb-4 flex items-center gap-2"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to the Benefits Register
        </button>

        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold text-gray-900 dark:text-white">{title}</h1>
            {record && (
              <p className="text-sm text-gray-500 dark:text-gray-400">
                <span className="font-mono text-blue-600 dark:text-blue-400">{ref}</span>
                {projectName ? ` · ${projectName}` : ''}
              </p>
            )}
          </div>
          {mode === 'view' && record && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => navigate('/simulator/benefits/my-benefits')}
                className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-sm hover:bg-gray-50 dark:hover:bg-gray-700"
              >
                <TrendingUp className="h-4 w-4" /> My benefits
              </button>
              <RowActionButton variant="edit" label="Edit" onClick={() => navigate(`/simulator/benefits/${encodeURIComponent(ref)}/edit`)} />
              <RowActionButton variant="delete" label="Delete" onClick={remove} />
              <ExportRecordMenu sections={exportSections} record={exportRecord} baseFilename={`Practice benefit ${ref}`} />
            </div>
          )}
        </div>

        {loading && <p className="text-sm text-gray-500 dark:text-gray-400">Loading…</p>}
        {!loading && error && !record && mode !== 'create' && (
          <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>
        )}

        {!loading && (mode === 'create' || record) && (
          <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-4 space-y-4">
            <DetailAuditTabList activeTab={tab} onChange={setTab} ariaLabel="Practice benefit sections" />

            {tab === 'audit' && (
              <AuditDetailsPanel description="Who added and last changed this practice benefit.">
                {!record ? (
                  <p className="text-sm text-gray-500 dark:text-gray-400">Audit details appear after this record is saved.</p>
                ) : (
                  <>
                    <AuditCard title="Identity" description="How this benefit is labelled.">
                      <AuditField label="Benefit ID" value={ref} />
                      <AuditField label="Practice project" value={projectName} />
                    </AuditCard>
                    <AuditCard title="Classification" description="Category and current status.">
                      <AuditField label="Category" value={labelOf(CATEGORY_OPTIONS, record.benefit_category)} />
                      <AuditField label="Status" value={labelOf(STATUS_OPTIONS, record.benefit_status)} />
                      <AuditField label="Owner" value={record.owner_user_id ? userLabels[record.owner_user_id] || null : null} />
                    </AuditCard>
                    <AuditCard title="Record history" description="When this record was created and last changed.">
                      <AuditField label="Created by" value={record.created_by ? userLabels[record.created_by] || null : null} />
                      <AuditTimestampPair dateLabel="Created" value={record.created_at} />
                      <AuditField label="Last updated by" value={record.updated_by ? userLabels[record.updated_by] || null : null} />
                      <AuditTimestampPair dateLabel="Last updated" value={record.updated_at} />
                    </AuditCard>
                  </>
                )}
              </AuditDetailsPanel>
            )}

            {tab !== 'audit' && mode === 'view' && record && (
              <dl>
                <Fact label="Practice project">{projectName}</Fact>
                <Fact label="Description">{record.benefit_description}</Fact>
                <Fact label="Category">{labelOf(CATEGORY_OPTIONS, record.benefit_category)}</Fact>
                <Fact label="Type">{labelOf(TYPE_OPTIONS, record.benefit_type)}</Fact>
                <Fact label="Unit">{record.measurement_unit}</Fact>
                <Fact label="Baseline">{num(record.baseline_value)}</Fact>
                <Fact label="Target">{num(record.target_value)}</Fact>
                <Fact label="Current value">{num(record.current_value)}</Fact>
                <Fact label="Measure">{labelOf(FREQUENCY_OPTIONS, record.tracking_frequency)}</Fact>
                <Fact label="Expected by">{date(record.expected_realization_date)}</Fact>
                <Fact label="Status">{labelOf(STATUS_OPTIONS, record.benefit_status)}</Fact>
              </dl>
            )}

            {tab !== 'audit' && mode !== 'view' && (
              <FieldHelpScope helpKeys={HELP_KEYS}>
                <fieldset disabled={saving} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="sm:col-span-2">
                    <FieldLabelWithHelp helpKey={HELP('practice_project_id')} htmlFor="spb-project" required listOptions={false}>Practice project</FieldLabelWithHelp>
                    <SelectField
                      id="spb-project"
                      options={projectOptions}
                      value={form.practice_project_id}
                      onChange={(v) => set('practice_project_id', v)}
                      placeholder="Choose a practice project"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <FieldLabelWithHelp helpKey={HELP('benefit_name')} htmlFor="spb-name" required>Benefit name</FieldLabelWithHelp>
                    <input id="spb-name" className={inputClass} maxLength={200} value={form.benefit_name} onChange={(e) => set('benefit_name', e.target.value)} />
                  </div>
                  <div className="sm:col-span-2">
                    <FieldLabelWithHelp helpKey={HELP('benefit_description')} htmlFor="spb-desc">Description</FieldLabelWithHelp>
                    <textarea id="spb-desc" rows={3} className={inputClass} value={form.benefit_description || ''} onChange={(e) => set('benefit_description', e.target.value)} />
                  </div>
                  <div>
                    <FieldLabelWithHelp helpKey={HELP('benefit_category')} htmlFor="spb-category">Category</FieldLabelWithHelp>
                    <SelectField id="spb-category" options={CATEGORY_OPTIONS} value={form.benefit_category} onChange={(v) => set('benefit_category', v)} forceNative />
                  </div>
                  <div>
                    <FieldLabelWithHelp helpKey={HELP('benefit_type')} htmlFor="spb-type">Type</FieldLabelWithHelp>
                    <SelectField id="spb-type" options={TYPE_OPTIONS} value={form.benefit_type} onChange={(v) => set('benefit_type', v)} forceNative />
                  </div>
                  <div>
                    <FieldLabelWithHelp helpKey={HELP('measurement_unit')} htmlFor="spb-unit">Unit</FieldLabelWithHelp>
                    <input id="spb-unit" className={inputClass} maxLength={50} placeholder="e.g. days, %, USD per month" value={form.measurement_unit || ''} onChange={(e) => set('measurement_unit', e.target.value)} />
                  </div>
                  <div>
                    <FieldLabelWithHelp helpKey={HELP('tracking_frequency')} htmlFor="spb-frequency">Measure</FieldLabelWithHelp>
                    <SelectField id="spb-frequency" options={FREQUENCY_OPTIONS} value={form.tracking_frequency} onChange={(v) => set('tracking_frequency', v)} forceNative />
                  </div>
                  <div>
                    <FieldLabelWithHelp helpKey={HELP('baseline_value')} htmlFor="spb-baseline" isAmount>Baseline</FieldLabelWithHelp>
                    <SmartAmountInput id="spb-baseline" value={form.baseline_value} onChange={(v) => set('baseline_value', v ?? null)} decimals={2} placeholder="e.g. 40 or 1.5m" />
                  </div>
                  <div>
                    <FieldLabelWithHelp helpKey={HELP('target_value')} htmlFor="spb-target" isAmount>Target</FieldLabelWithHelp>
                    <SmartAmountInput id="spb-target" value={form.target_value} onChange={(v) => set('target_value', v ?? null)} decimals={2} placeholder="e.g. 25 or 2m" />
                  </div>
                  <div>
                    <FieldLabelWithHelp helpKey={HELP('expected_realization_date')} htmlFor="spb-expected">Expected by</FieldLabelWithHelp>
                    <RegionalDateInput id="spb-expected" value={form.expected_realization_date || ''} onChange={(v) => set('expected_realization_date', v)} />
                  </div>
                  <div>
                    <FieldLabelWithHelp helpKey={HELP('benefit_status')} htmlFor="spb-status">Status</FieldLabelWithHelp>
                    <SelectField id="spb-status" options={STATUS_OPTIONS} value={form.benefit_status} onChange={(v) => set('benefit_status', v)} forceNative />
                  </div>
                </fieldset>
                {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300 mt-3">{error}</p>}
                <div className="flex flex-wrap justify-end gap-2 mt-4">
                  <button type="button" onClick={cancel} disabled={saving}
                    className="px-4 py-2 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-sm text-gray-800 dark:text-gray-100 hover:bg-gray-50 dark:hover:bg-gray-700">
                    Cancel
                  </button>
                  <button type="button" onClick={save} disabled={saving || Boolean(problem) || !dirty}
                    className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm hover:bg-blue-700 disabled:opacity-50">
                    {saving ? 'Saving…' : mode === 'create' ? 'Add benefit' : 'Save changes'}
                  </button>
                </div>
              </FieldHelpScope>
            )}
            {mode === 'view' && error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
          </div>
        )}
      </div>
      {dialog}
      {modal}
    </div>
  )
}
