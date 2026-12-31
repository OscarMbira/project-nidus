/**
 * v1372 — one donor report (R2, R3, R6, R7, R8, R10, R14), a routed page (rule 65): <base>/:ref · <base>/:ref/edit.
 * :ref is the report reference (rule 16.1) or its id. Sections follow the grant's template. Any project member writes
 * the draft; the project manager (or a PMO admin) submits. Platform: the project manager signs off results and the
 * finance approver signs off figures — two different people, each with a comment (rule 53); the second sign-off
 * updates the Grant Register and Results Framework. Simulator: the practice donor checks the report at once.
 * An approved report shows the copy kept at approval; a PMO admin can open a correction (next version).
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Paperclip } from 'lucide-react'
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
import SmartAmountInput from '../SmartAmountInput.jsx'
import ExportRecordMenu from '../ExportRecordMenu.jsx'
import RowActionButton from '../RowActionButton.jsx'
import { useConfirmDialog } from '../ConfirmDialog.jsx'
import {
  BackButton, Chip, ErrorLine, Fact, MiniTable, ModuleOff, PageTitle, ReportStatusChip, Section, fileSize, inputClass, muted,
  panel, primaryBtn, secondaryBtn, smallBtn, useDates, useHelpSchema,
} from './common.jsx'

const PEOPLE = [['women', 'Women'], ['men', 'Men'], ['girls', 'Girls'], ['boys', 'Boys'], ['disability', 'Of whom with a disability']]

/** The editable parts of a report, as the form keeps them. */
function formFrom(m) {
  return {
    indicators: Object.fromEntries((m.indicators || []).map((i) => [i.indicator_record_id, { value: i.period_value ?? null, comment: i.comment || '' }])),
    spend: Object.fromEntries((m.spend || []).map((l) => [l.line_name, { value: l.period_spend ?? null, note: l.variance_note || '' }])),
    people: Object.fromEntries(PEOPLE.map(([k]) => [k, m.beneficiaries?.[k] ?? ''])),
    narratives: { ...(m.narratives || {}) },
    riskNotes: Object.fromEntries((m.risks || []).map((r) => [r.id, r.note || ''])),
    rate: m.rate ?? '',
    rateReason: m.rate_reason || '',
  }
}

function payloadFrom(form, model) {
  return {
    indicators: Object.entries(form.indicators).map(([id, v]) => ({ indicator_record_id: id, period_value: v.value ?? '', comment: v.comment })),
    spend: Object.entries(form.spend).map(([line, v]) => ({ line_name: line, period_spend: v.value ?? '', variance_note: v.note })),
    beneficiaries: Object.fromEntries(Object.entries(form.people).map(([k, v]) => [k, v === null ? '' : String(v)])),
    narratives: form.narratives,
    risk_notes: form.riskNotes,
    ...(model.setup?.grant_currency === model.setup?.spending_currency ? {} : { rate: api.toNumberText(form.rate), rate_reason: form.rateReason }),
  }
}

export default function DonorReportPage({ mode = 'view' }) {
  const { ref } = useParams()
  const navigate = useNavigate()
  const { db, app } = useAppConfig()
  const schema = useHelpSchema()
  const { showSuccess, modal } = useSuccessModal()
  const { confirm, dialog } = useConfirmDialog()
  const editing = mode === 'edit'
  const [model, setModel] = useState(undefined)
  const [form, setForm] = useState(null)
  const [start, setStart] = useState(null)
  const [tab, setTab] = useState('details')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [moduleOff, setModuleOff] = useState(false)
  const [decision, setDecision] = useState({ kind: '', comment: '' })
  const [correction, setCorrection] = useState(null)
  const [portalId, setPortalId] = useState('')
  const dates = useDates(app === 'simulator' ? null : model?.project?.id)
  const base = api.reportBase(app)

  const load = useCallback(async () => {
    setError('')
    try {
      const got = await api.getReport(db, ref)
      const f = formFrom(got)
      setForm(f)
      setStart(f)
      setModel(got)
    } catch (e) {
      if (e.reason === 'module_off') setModuleOff(true)
      else setError(e.message)
      setModel((prev) => (prev === undefined ? null : prev))
    }
  }, [db, ref])

  useEffect(() => {
    let cancelled = false
    Promise.resolve().then(() => { if (!cancelled) load() })
    return () => { cancelled = true }
  }, [load])

  // An approved or submitted report cannot be edited: the edit address shows the report.
  useEffect(() => {
    if (editing && model && !model.permissions?.can_edit) navigate(`${base}/${encodeURIComponent(model.reference || model.id)}`, { replace: true })
  }, [editing, model, navigate, base])

  const dirty = editing && start !== null && JSON.stringify(form) !== JSON.stringify(start)
  const { confirmDiscard } = useUnsavedChangesGuard(dirty, 'You have unsaved changes to this donor report.')

  const sameCurrency = model?.setup?.grant_currency === model?.setup?.spending_currency
  const rateNumber = sameCurrency ? 1 : Number(api.toNumberText(form?.rate))
  const gc = model?.setup?.grant_currency || ''
  const sc = model?.setup?.spending_currency || ''

  /** Spending lines with this period's grant-currency amount, total to date and whether a note is needed — live while editing. */
  const spendRows = useMemo(() => (model?.spend || []).map((l) => {
    if (!editing || !form) return l
    const v = form.spend[l.line_name]?.value
    const grantAmount = v === null || v === undefined || v === '' || !(rateNumber > 0) ? null : Math.round((Number(v) / rateNumber) * 100) / 100
    const toDate = Number(l.previous || 0) + Number(grantAmount || 0)
    const pctSpent = l.budget > 0 ? Math.round((10000 * toDate) / l.budget) / 100 : null
    return { ...l, period_spend: v, period_spend_grant: grantAmount, to_date: toDate, pct_spent: pctSpent, needs_note: pctSpent !== null && pctSpent - model.elapsed_pct > model.threshold_pct }
  }), [model, form, editing, rateNumber])

  const indicatorRows = useMemo(() => (model?.indicators || []).map((i) => {
    if (!editing || !form) return i
    const v = form.indicators[i.indicator_record_id]?.value
    const has = v !== null && v !== undefined && v !== ''
    const toDate = i.rollup === 'latest' ? (has ? Number(v) : i.previous) : Number(i.previous || 0) + (has ? Number(v) : 0)
    return { ...i, period_value: v, to_date: toDate, achieved_pct: i.target ? Math.round((10000 * toDate) / i.target) / 100 : null }
  }), [model, form, editing])

  const setPart = (part, key, field) => (value) => setForm((f) => ({ ...f, [part]: { ...f[part], [key]: { ...f[part][key], [field]: value } } }))

  const save = async () => {
    setBusy(true)
    setError('')
    try {
      const res = await api.saveReport(db, model.id, payloadFrom(form, model))
      // The view route keeps this component mounted (same element), so reload what was saved
      // rather than showing the copy loaded before the save.
      await load()
      showSuccess({
        recordId: res.reference || model.reference,
        operation: 'updated',
        message: res.problems?.length ? `Draft saved. Still to do: ${res.problems.join(' ')}` : 'Draft saved. It is ready to submit.',
        onOk: () => navigate(`${base}/${encodeURIComponent(res.reference || model.id)}`, { replace: true }),
      })
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const submit = async () => {
    const practice = model.permissions?.is_practice
    const ok = await confirm({
      title: `Submit ${model.reference}?`,
      message: practice
        ? 'The practice donor checks the report now and either accepts it or sends it back with reasons.'
        : 'The report becomes read-only. The project manager signs off the results and the finance approver the figures.',
      confirmLabel: 'Submit',
    })
    if (!ok) return
    setBusy(true)
    setError('')
    try {
      const res = await api.submitReport(db, model.id)
      await load()
      if (res.practice && !res.practice.accepted) {
        showSuccess({ recordId: model.reference, operation: 'updated', message: 'The practice donor sent the report back. See the reasons on the report.' })
      } else {
        showSuccess({
          recordId: model.reference,
          operation: 'updated',
          message: res.status === 'approved'
            ? 'The practice donor accepted the report. The Grant Register and Results Framework are updated.'
            : 'Submitted. The approvers have been told.',
        })
      }
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const decide = async (kind, approve) => {
    setBusy(true)
    setError('')
    try {
      const res = await api.decideReport(db, model.id, kind, approve ? 'approve' : 'return', decision.comment.trim())
      setDecision({ kind: '', comment: '' })
      await load()
      const unmatched = res.unmatched_lines?.length ? ` These budget lines are not in the Grant Register, so their spending was not added: ${res.unmatched_lines.join(', ')}.` : ''
      showSuccess({
        recordId: model.reference,
        operation: 'updated',
        message: !approve ? 'The report is back to draft with your comment.'
          : res.status === 'approved' ? `Approved. The Grant Register and Results Framework are updated.${unmatched}`
            : 'Your sign-off is recorded. The report waits for the other sign-off.',
      })
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const openCorrection = async () => {
    setBusy(true)
    setError('')
    try {
      const res = await api.openCorrection(db, model.id, correction.trim())
      setCorrection(null)
      showSuccess({
        recordId: res.reference,
        operation: 'created',
        message: 'A correction (next version) is open as a draft. It needs both sign-offs again.',
        onOk: () => navigate(`${base}/${encodeURIComponent(res.reference || res.id)}/edit`),
      })
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const publish = async () => {
    setBusy(true)
    setError('')
    try {
      const res = await api.publishToPortal(db, model.id, portalId)
      setPortalId('')
      await load()
      showSuccess({ recordId: model.reference, operation: 'updated', message: `Published to the ${res.portal} portal. Its guests have been told.` })
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const addFiles = async (list) => {
    setBusy(true)
    setError('')
    try {
      for (const file of Array.from(list || [])) {
        // One at a time so a slow connection does not time out every upload together.
        await api.uploadAnnex(db, app, model.project.id, model.id, file)
      }
      const got = await api.getReport(db, model.id)
      setModel((m) => ({ ...m, annexes: got.annexes }))
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const removeFile = async (a) => {
    const ok = await confirm({ title: `Remove ${a.name}?`, message: 'It is removed from the report.', confirmLabel: 'Remove', danger: true })
    if (!ok) return
    try {
      await api.deleteAnnex(db, a.id)
      setModel((m) => ({ ...m, annexes: m.annexes.filter((x) => x.id !== a.id) }))
    } catch (e) {
      setError(e.message)
    }
  }

  const openFile = async (a) => {
    try {
      window.open(await api.annexLink(db, a.path), '_blank', 'noopener')
    } catch (e) {
      setError(e.message)
    }
  }

  const cancel = () => {
    const go = () => navigate(`${base}/${encodeURIComponent(model.reference || model.id)}`)
    if (dirty) confirmDiscard(go)
    else go()
  }

  if (model === undefined && !moduleOff) return <div className={`p-8 ${muted}`}>Loading…</div>
  if (moduleOff) return <div className="px-4 py-6 max-w-3xl mx-auto"><BackButton /><ModuleOff /></div>
  if (!model) {
    return (
      <div className="px-4 py-6 max-w-3xl mx-auto">
        <BackButton />
        <ErrorLine message={error} />
        <p className={`text-sm ${muted}`}>This donor report could not be found.</p>
      </div>
    )
  }

  const perms = model.permissions || {}
  const projectQuery = `?projectId=${encodeURIComponent(model.project?.code || model.project?.id || '')}`
  const viewModel = { ...model, indicators: indicatorRows, spend: spendRows }
  const exportData = api.buildDonorReportExport(model, { date: dates.date })
  const fileBase = `Donor report ${model.reference || ''} ${model.grant?.display_id || ''}`.trim()
  const approvals = (model.approvals || []).filter((a) => a.current)
  const signoff = (kind) => approvals.find((a) => a.kind === kind && a.decision === 'approved')
  const helpKeys = [
    `${schema}.donor_report_indicator_values.period_value`, `${schema}.donor_report_indicator_values.comment`,
    `${schema}.donor_report_spend_lines.period_spend`, `${schema}.donor_report_spend_lines.variance_note`,
    `${schema}.donor_reports.rate`, `${schema}.donor_reports.rate_reason`, `${schema}.donor_reports.beneficiaries`,
    `${schema}.donor_reports.narratives`, `${schema}.donor_reports.risk_notes`, `${schema}.donor_report_annexes.file_name`,
    `${schema}.donor_report_approvals.justification`, `${schema}.donor_reports.correction_reason`,
  ]
  const peopleTotal = PEOPLE.slice(0, 4).reduce((s, [k]) => s + (Number(form.people[k]) || 0), 0)

  const renderSection = (s) => {
    if (s.kind === 'summary' || s.kind === 'narrative') {
      const id = `dr-n-${s.key}`
      return (
        <Section key={s.key} title={s.label}>
          {editing ? (
            <>
              <FieldLabelWithHelp helpKey={`${schema}.donor_reports.narratives`} htmlFor={id} className="block text-sm font-medium" required>{s.label}</FieldLabelWithHelp>
              <textarea id={id} rows={5} maxLength={10000} className={inputClass} value={form.narratives[s.key] || ''} onChange={(e) => setForm((f) => ({ ...f, narratives: { ...f.narratives, [s.key]: e.target.value } }))} />
              {perms.is_practice && <p className={`text-xs ${muted}`}>{(form.narratives[s.key] || '').trim().length} characters · the practice donor expects at least 50.</p>}
            </>
          ) : <p className="text-sm whitespace-pre-wrap">{model.narratives?.[s.key] || <span className={muted}>Not written yet.</span>}</p>}
        </Section>
      )
    }
    if (s.kind === 'results') {
      return (
        <Section key={s.key} title={s.label}>
          {editing && <FieldLabelWithHelp helpKey={`${schema}.donor_report_indicator_values.period_value`} htmlFor="dr-ind-0" className="block text-sm font-medium">This period&apos;s values</FieldLabelWithHelp>}
          <MiniTable
            headers={['Indicator', 'Baseline', 'Target', 'Before', 'This period', 'To date', 'Achieved', 'Comment']}
            numeric={[1, 2, 3, 5, 6]}
            empty="No indicators are chosen for this grant. Choose them in Grant set-up."
            rows={indicatorRows.map((i, idx) => [
              <span key="n">{[i.code, i.name].filter(Boolean).join(' ')}{i.unit ? <span className={`block text-xs ${muted}`}>{i.unit} · {api.ROLLUP_LABELS[i.rollup]}</span> : null}</span>,
              api.num(i.baseline), api.num(i.target), api.num(i.previous),
              editing
                ? <SmartAmountInput key="v" id={`dr-ind-${idx}`} ariaLabel={`This period for ${i.name}`} value={form.indicators[i.indicator_record_id]?.value ?? null} onChange={setPart('indicators', i.indicator_record_id, 'value')} decimals={2} className="w-28" />
                : api.num(i.period_value),
              api.num(i.to_date), api.pct(i.achieved_pct),
              editing
                ? <input key="c" aria-label={`Comment for ${i.name}`} className={inputClass} maxLength={1000} value={form.indicators[i.indicator_record_id]?.comment || ''} onChange={(e) => setPart('indicators', i.indicator_record_id, 'comment')(e.target.value)} />
                : (i.comment || ''),
            ])}
          />
        </Section>
      )
    }
    if (s.kind === 'financial') {
      return (
        <Section key={s.key} title={s.label}>
          {!sameCurrency && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <FieldLabelWithHelp helpKey={`${schema}.donor_reports.rate`} htmlFor="dr-rate" className="block text-sm font-medium mb-1" required>{`Exchange rate (${sc} for 1 ${gc})`}</FieldLabelWithHelp>
                {editing
                  ? <input id="dr-rate" inputMode="decimal" className={inputClass} value={form.rate ?? ''} onChange={(e) => setForm((f) => ({ ...f, rate: e.target.value }))} />
                  : <p className="text-sm">{model.rate ? api.num(model.rate, 6) : '—'}</p>}
                <p className={`text-xs mt-1 ${muted}`}>
                  {model.stored_rate ? `Stored rate for the period end: ${api.num(model.stored_rate, 6)}.` : 'No stored rate was found for the period end; enter the rate used.'}
                </p>
              </div>
              {(editing ? model.stored_rate === null || Number(api.toNumberText(form.rate)) !== Number(model.stored_rate) : model.rate_reason) && (
                <div>
                  <FieldLabelWithHelp helpKey={`${schema}.donor_reports.rate_reason`} htmlFor="dr-rate-reason" className="block text-sm font-medium mb-1" required>Why this rate</FieldLabelWithHelp>
                  {editing
                    ? <input id="dr-rate-reason" maxLength={1000} className={inputClass} value={form.rateReason} onChange={(e) => setForm((f) => ({ ...f, rateReason: e.target.value }))} />
                    : <p className="text-sm">{model.rate_reason}</p>}
                </div>
              )}
            </div>
          )}
          {editing && <FieldLabelWithHelp helpKey={`${schema}.donor_report_spend_lines.period_spend`} htmlFor="dr-spend-0" className="block text-sm font-medium">{`Spending this period (${sc})`}</FieldLabelWithHelp>}
          <MiniTable
            headers={['Budget line', `Budget (${gc})`, `This period (${sc})`, `This period (${gc})`, `To date (${gc})`, 'Spent', 'Note']}
            numeric={[1, 3, 4, 5]}
            empty="The grant has no budget lines. Add them in the Grant Register."
            rows={spendRows.map((l, idx) => [
              l.line_name, api.num(l.budget),
              editing
                ? <SmartAmountInput key="v" id={`dr-spend-${idx}`} ariaLabel={`Spending this period on ${l.line_name}`} value={form.spend[l.line_name]?.value ?? null} onChange={setPart('spend', l.line_name, 'value')} decimals={2} className="w-32" />
                : api.num(l.period_spend),
              api.num(l.period_spend_grant), api.num(l.to_date),
              <span key="p" className={l.needs_note ? 'text-amber-700 dark:text-amber-300 font-medium' : ''}>{api.pct(l.pct_spent)}</span>,
              editing
                ? <input key="n" aria-label={`Note for ${l.line_name}`} placeholder={l.needs_note ? 'Note needed: spending is ahead of time' : ''} className={inputClass} maxLength={1000} value={form.spend[l.line_name]?.note || ''} onChange={(e) => setPart('spend', l.line_name, 'note')(e.target.value)} />
                : (l.variance_note || ''),
            ])}
          />
          <p className={`text-xs ${muted}`}>
            {`${api.num(model.elapsed_pct, 1)}% of the grant time has passed by the period end. A line spent more than ${api.num(model.threshold_pct, 1)} points ahead of that needs a note.`}
          </p>
        </Section>
      )
    }
    if (s.kind === 'beneficiaries') {
      return (
        <Section key={s.key} title={s.label}>
          {editing && <FieldLabelWithHelp helpKey={`${schema}.donor_reports.beneficiaries`} htmlFor="dr-people-women" className="block text-sm font-medium">People reached this period</FieldLabelWithHelp>}
          <dl className="grid gap-3 grid-cols-2 sm:grid-cols-3">
            {PEOPLE.map(([k, label]) => (
              <div key={k}>
                <dt className={`text-xs ${muted}`}>{label}</dt>
                <dd>
                  {editing
                    ? <input id={`dr-people-${k}`} aria-label={label} type="number" min={0} step={1} inputMode="numeric" className={inputClass} value={form.people[k] ?? ''} onChange={(e) => setForm((f) => ({ ...f, people: { ...f.people, [k]: e.target.value } }))} />
                    : <span className="text-sm">{api.num(model.beneficiaries?.[k], 0)}</span>}
                </dd>
              </div>
            ))}
            <Fact label="Total">{api.num(editing ? peopleTotal : model.beneficiaries?.total, 0)}</Fact>
          </dl>
        </Section>
      )
    }
    if (s.kind === 'risks') {
      return (
        <Section key={s.key} title={s.label}>
          {editing && (model.risks || []).length > 0 && <FieldLabelWithHelp helpKey={`${schema}.donor_reports.risk_notes`} htmlFor="dr-risk-0" className="block text-sm font-medium">Notes for the donor</FieldLabelWithHelp>}
          <MiniTable
            headers={['Risk', 'Rating', 'Note for the donor']}
            empty="No open risks rated High or above."
            rows={(model.risks || []).map((r, idx) => [
              [r.code, r.title].filter(Boolean).join(' '), r.level || api.num(r.score, 0),
              editing
                ? <input key="n" id={`dr-risk-${idx}`} aria-label={`Note for ${r.title}`} className={inputClass} maxLength={1000} value={form.riskNotes[r.id] || ''} onChange={(e) => setForm((f) => ({ ...f, riskNotes: { ...f.riskNotes, [r.id]: e.target.value } }))} />
                : (r.note || ''),
            ])}
          />
        </Section>
      )
    }
    if (s.kind === 'annexes') {
      return (
        <Section key={s.key} title={s.label}>
          <ul className="divide-y divide-gray-100 dark:divide-gray-700">
            {(model.annexes || []).map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span className="min-w-0"><span className="block truncate">{a.name}</span><span className={`text-xs ${muted}`}>{fileSize(a.size)}</span></span>
                <span className="flex gap-1 shrink-0">
                  {a.path && <button type="button" className={smallBtn} onClick={() => openFile(a)}>Open</button>}
                  {editing && <RowActionButton variant="delete" label={`Remove ${a.name}`} onClick={() => removeFile(a)} />}
                </span>
              </li>
            ))}
            {!(model.annexes || []).length && <li className={`py-2 text-sm ${muted}`}>No annexes.</li>}
          </ul>
          {editing && (
            <label className={`${secondaryBtn} cursor-pointer w-fit`} data-help="exempt">
              <Paperclip className="h-4 w-4" aria-hidden="true" /> {busy ? 'Uploading…' : 'Add annexes'}
              <input type="file" multiple className="sr-only" disabled={busy} onChange={(e) => { addFiles(e.target.files); e.target.value = '' }} />
            </label>
          )}
        </Section>
      )
    }
    return null
  }

  const decisionPanel = (kind, label, allowed) => {
    const given = signoff(kind)
    return (
      <div className="rounded-lg border border-gray-200 dark:border-gray-700 p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-medium">{label}</span>
          {given ? <Chip tone="green">Approved by {given.by}</Chip> : <Chip tone="amber">Waiting</Chip>}
        </div>
        {given?.justification && <p className={`text-xs ${muted}`}>“{given.justification}”</p>}
        {!given && allowed && (decision.kind === kind ? (
          <>
            <FieldLabelWithHelp helpKey={`${schema}.donor_report_approvals.justification`} htmlFor={`dr-decide-${kind}`} className="block text-sm font-medium" required>Comment</FieldLabelWithHelp>
            <textarea id={`dr-decide-${kind}`} rows={3} maxLength={2000} className={inputClass} value={decision.comment} onChange={(e) => setDecision((d) => ({ ...d, comment: e.target.value }))} />
            <div className="flex flex-wrap gap-2">
              <button type="button" className={primaryBtn} disabled={busy || !decision.comment.trim()} onClick={() => decide(kind, true)}>Approve</button>
              <button type="button" className={secondaryBtn} disabled={busy || !decision.comment.trim()} onClick={() => decide(kind, false)}>Return to draft</button>
              <button type="button" className={secondaryBtn} disabled={busy} onClick={() => setDecision({ kind: '', comment: '' })}>Cancel</button>
            </div>
          </>
        ) : <button type="button" className={secondaryBtn} onClick={() => setDecision({ kind, comment: '' })}>Decide</button>)}
      </div>
    )
  }

  return (
    <div className="text-gray-900 dark:text-gray-100 px-4 py-6">
      <div className="max-w-5xl mx-auto space-y-4">
        <BackButton label="Back to donor reports" />
        <PageTitle
          title={editing ? `Edit ${model.reference}` : `${model.grant?.title || 'Grant'} — report ${model.period?.number ?? ''}`}
          subtitle={<>{model.reference} · version {model.version} · <ReportStatusChip report={model} /> · {dates.date(model.period?.start)} – {dates.date(model.period?.end)} · due {dates.date(model.period?.due)}</>}
        >
          {!editing && perms.can_edit && <button type="button" className={secondaryBtn} onClick={() => navigate('edit')}>Edit</button>}
          {!editing && perms.can_submit && <button type="button" className={primaryBtn} disabled={busy || (model.problems || []).length > 0} onClick={submit}>Submit</button>}
          {!editing && <button type="button" className={secondaryBtn} onClick={() => api.downloadDonorWorkbook(model, fileBase, { date: dates.date }).catch((e) => setError(e.message))}>Donor workbook</button>}
          {!editing && <ExportRecordMenu sections={exportData.sections} record={exportData.record} baseFilename={fileBase} />}
        </PageTitle>
        <ErrorLine message={error} />

        {model.superseded_by && (
          <p className={`${panel} p-3 text-sm`}>This version was replaced by correction <Link className="text-blue-700 dark:text-blue-300 underline" to={`${base}/${encodeURIComponent(model.superseded_by)}`}>{model.superseded_by}</Link>.</p>
        )}
        {model.correction_of_reference && (
          <p className={`${panel} p-3 text-sm`}>Correction of <Link className="text-blue-700 dark:text-blue-300 underline" to={`${base}/${encodeURIComponent(model.correction_of_reference)}`}>{model.correction_of_reference}</Link>: {model.correction_reason}</p>
        )}
        {model.status === 'draft' && model.returned_comment && (
          <div role="status" className="rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/30 p-3 text-sm text-red-800 dark:text-red-200">
            <p className="font-medium">{perms.is_practice ? 'The practice donor sent this report back:' : `Returned by ${model.returned_by || 'an approver'}:`}</p>
            <p className="whitespace-pre-wrap">{model.returned_comment}</p>
          </div>
        )}
        {perms.is_practice && model.practice_feedback?.accepted && (
          <p role="status" className="rounded-lg border border-green-200 dark:border-green-800 bg-green-50 dark:bg-green-900/30 p-3 text-sm text-green-800 dark:text-green-200">
            The practice donor accepted this report. The Grant Register and Results Framework were updated.
          </p>
        )}
        {!editing && model.status === 'draft' && (model.problems || []).length > 0 && (
          <div className={`${panel} p-3 text-sm`}>
            <p className="font-medium">Before it can be submitted:</p>
            <ul className="list-disc pl-5">{model.problems.map((p) => <li key={p}>{p}</li>)}</ul>
          </div>
        )}

        {!editing && model.status === 'submitted' && !perms.is_practice && (
          <Section title="Sign-off">
            <FieldHelpScope helpKeys={helpKeys} formKey="donor-report-signoff">
              <div className="grid gap-3 sm:grid-cols-2">
                {decisionPanel('results', 'Results and narrative (project manager)', perms.can_approve_results)}
                {decisionPanel('finance', 'Figures and exchange rate (finance approver)', perms.can_approve_finance)}
              </div>
            </FieldHelpScope>
          </Section>
        )}

        {!editing && (perms.can_correct || perms.can_publish) && (
          <Section title="After approval">
            <FieldHelpScope helpKeys={helpKeys} formKey="donor-report-after">
              <div className="flex flex-wrap items-end gap-3">
                {perms.can_publish && (model.portals || []).length > 0 && (
                  <>
                    <div className="min-w-[14rem]">
                      <label htmlFor="dr-portal" className="block text-sm font-medium mb-1" data-help="exempt">Publish to a client or donor portal</label>
                      <SelectField id="dr-portal" options={model.portals.filter((p) => !p.published).map((p) => ({ value: p.id, label: p.name }))} value={portalId} onChange={setPortalId} placeholder="Choose a portal…" />
                    </div>
                    <button type="button" className={primaryBtn} disabled={busy || !portalId} onClick={publish}>Publish</button>
                  </>
                )}
                {perms.can_correct && correction === null && <button type="button" className={secondaryBtn} onClick={() => setCorrection('')}>Open a correction</button>}
              </div>
              {(model.portals || []).some((p) => p.published) && (
                <p className={`text-xs ${muted}`}>On portal: {model.portals.filter((p) => p.published).map((p) => p.name).join(', ')}</p>
              )}
              {correction !== null && (
                <div className="space-y-2">
                  <FieldLabelWithHelp helpKey={`${schema}.donor_reports.correction_reason`} htmlFor="dr-correction" className="block text-sm font-medium" required>Reason for the correction</FieldLabelWithHelp>
                  <textarea id="dr-correction" rows={3} maxLength={2000} className={inputClass} value={correction} onChange={(e) => setCorrection(e.target.value)} />
                  <div className="flex gap-2">
                    <button type="button" className={primaryBtn} disabled={busy || !correction.trim()} onClick={openCorrection}>Open correction</button>
                    <button type="button" className={secondaryBtn} onClick={() => setCorrection(null)}>Cancel</button>
                  </div>
                </div>
              )}
            </FieldHelpScope>
          </Section>
        )}

        <DetailAuditTabList activeTab={tab} onChange={setTab} detailsLabel="Report" />

        {tab === 'audit' && (
          <AuditDetailsPanel description="Who wrote, submitted and signed off this report.">
            <AuditCard title="Identity">
              <AuditField label="ID" value={model.reference || '—'} />
              <AuditField label="Version" value={String(model.version)} />
              <AuditField label="Grant" value={[model.grant?.display_id, model.grant?.title].filter(Boolean).join(' — ')} />
            </AuditCard>
            <AuditCard title="Classification">
              <AuditField label="Status" value={api.reportStatus(model).label} />
              <AuditField label="Period" value={`${model.period?.number}: ${dates.date(model.period?.start)} – ${dates.date(model.period?.end)}`} />
              <AuditField label="Template" value={model.setup?.template_name || '—'} />
              <AuditField label="Project" value={model.project?.code || model.project?.name || '—'} />
            </AuditCard>
            <AuditCard title="Record history">
              <AuditField label="Started by" value={model.created_by || '—'} />
              <AuditField label="Started" value={dates.when(model.created_at)} />
              <AuditField label="Last changed by" value={model.updated_by || '—'} />
              <AuditField label="Last changed" value={dates.when(model.updated_at)} />
              <AuditField label="Submitted by" value={model.submitted_by || '—'} />
              <AuditField label="Submitted" value={model.submitted_at ? dates.when(model.submitted_at) : '—'} />
              <AuditField label="Approved" value={model.approved_at ? dates.when(model.approved_at) : '—'} />
            </AuditCard>
            <AuditCard title="Sign-offs and versions">
              {(model.approvals || []).map((a) => (
                <AuditField key={`${a.kind}${a.at}`} label={`${a.kind === 'finance' ? 'Finance' : 'Results'} · ${a.decision} · submission ${a.submission}`} value={`${a.by || '—'}, ${dates.when(a.at)}: ${a.justification}`} />
              ))}
              {(model.versions || []).map((v) => (
                <AuditField key={v.id} label={`Version ${v.version}`} value={`${v.reference || '—'} · ${api.STATUS_LABELS[v.status] || v.status}`} />
              ))}
            </AuditCard>
          </AuditDetailsPanel>
        )}

        {tab === 'details' && (
          <FieldHelpScope helpKeys={helpKeys} formKey="donor-report">
            <dl className={`${panel} p-4 grid gap-3 sm:grid-cols-3`}>
              <Fact label="Grant">{[viewModel.grant?.display_id, viewModel.grant?.title].filter(Boolean).join(' — ')}</Fact>
              <Fact label="Donor">{viewModel.grant?.donor || '—'}</Fact>
              <Fact label="Project">{[viewModel.project?.code, viewModel.project?.name].filter(Boolean).join(' — ')}</Fact>
              <Fact label="Currencies">{sameCurrency ? gc : `${gc} (grant) · ${sc} (spending)`}</Fact>
              <Fact label="Finance approver">{viewModel.setup?.finance_approver?.name || 'A PMO admin'}</Fact>
              <Fact label="Grant manager">{viewModel.setup?.grant_manager?.name || '—'}</Fact>
            </dl>
            <fieldset disabled={busy} className="space-y-4 mt-4">
              <legend className="sr-only">Report sections</legend>
              {(model.sections || []).map(renderSection)}
            </fieldset>
          </FieldHelpScope>
        )}

        {editing && tab === 'details' && (
          <div className="flex gap-2">
            <button type="button" className={primaryBtn} disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save draft'}</button>
            <button type="button" className={secondaryBtn} disabled={busy} onClick={cancel}>Cancel</button>
          </div>
        )}
        {!editing && <p className={`text-xs ${muted}`}><Link className="underline" to={`${api.donorBase(app)}${projectQuery}`}>All donor reports of this project</Link></p>}
      </div>
      {dialog}
      {modal}
    </div>
  )
}
