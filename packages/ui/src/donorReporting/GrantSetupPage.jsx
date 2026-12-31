/**
 * v1372 — set up one grant for donor reporting (R1, R4, R6, R9), a routed page (rule 65):
 *   <base>/grants/new?projectId=<code>&grant=<grant display ID or id> · <base>/grants/:grantKey · …/:grantKey/edit
 * :grantKey is the grant's Grant Register display ID (rule 16.1) or its id. The grant, its budget lines and the
 * indicators stay in the NGO registers; this page adds the template, currencies, approver, dates and indicators.
 * Saving creates the reporting periods; spending and indicator values already in the registers are kept as the
 * opening figures.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import { useUnsavedChangesGuard } from '@nidus/shared/context/UnsavedChangesContext'
import { useSuccessModal } from '@nidus/shared/hooks/useSuccessModal'
import { useModuleAccess } from '@nidus/shared/hooks/useModuleAccess.js'
import { useCurrencyOptions } from '@nidus/shared/hooks/useCurrencyOptions.js'
import * as api from '@nidus/shared/donorReporting/donorService.js'
import DetailAuditTabList from '../DetailAuditTabList.jsx'
import AuditDetailsPanel from '../AuditDetailsPanel.jsx'
import AuditCard from '../AuditCard.jsx'
import AuditField from '../AuditField.jsx'
import FieldLabelWithHelp from '../FieldLabelWithHelp.jsx'
import SelectField from '../SelectField.jsx'
import RegionalDateInput from '../RegionalDateInput.jsx'
import ExportRecordMenu from '../ExportRecordMenu.jsx'
import { useMyProjects } from '../mobileApprovals/ProjectPicker.jsx'
import {
  BackButton, ErrorLine, Fact, MODULE_CODE, MiniTable, ModuleOff, PageTitle, PeriodStatusChip, muted, panel,
  primaryBtn, secondaryBtn, useDates, useHelpSchema,
} from './common.jsx'

const EMPTY = {
  grantId: '', templateId: '', grantCurrency: '', spendingCurrency: '', financeApprover: '', grantManager: '',
  startDate: '', endDate: '', firstPeriodStart: '', indicators: [],
}

const sameForm = (a, b) => JSON.stringify(a) === JSON.stringify(b)

export default function GrantSetupPage({ mode = 'view' }) {
  const { grantKey } = useParams()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const { db, app } = useAppConfig()
  const schema = useHelpSchema()
  const access = useModuleAccess(MODULE_CODE)
  const { chosen, loading: projectsLoading, error: projectError } = useMyProjects(access.available, null, api.getMyProjects)
  const { options: currencyOptions, orgCurrency } = useCurrencyOptions()
  const { showSuccess, modal } = useSuccessModal()
  const creating = mode === 'create'
  const editing = mode === 'edit' || creating
  const [data, setData] = useState(null)
  const [form, setForm] = useState(EMPTY)
  const [start, setStart] = useState(null)
  const [tab, setTab] = useState('details')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const projectId = chosen?.id
  const dates = useDates(app === 'simulator' ? null : projectId)
  const base = api.donorBase(app)
  const projectQuery = chosen ? `?projectId=${encodeURIComponent(chosen.code || chosen.id)}` : ''
  const key = creating ? params.get('grant') : grantKey

  const load = useCallback(async () => {
    if (!projectId) return
    setError('')
    try {
      const got = await api.getSetup(db, projectId, key || null)
      const s = got.setup
      const g = got.grant
      const next = s
        ? {
          grantId: s.grant_record_id, templateId: s.template_id, grantCurrency: s.grant_currency, spendingCurrency: s.spending_currency,
          financeApprover: s.finance_approver || '', grantManager: s.grant_manager || '', startDate: s.start_date, endDate: s.end_date,
          firstPeriodStart: s.first_period_start, indicators: (got.indicators || []).map((i) => ({ id: i.indicator_record_id, rollup: i.rollup })),
        }
        : {
          ...EMPTY,
          grantId: g?.id || '',
          templateId: (got.templates || []).find((t) => t.is_system)?.id || '',
          startDate: /^\d{4}-\d{2}-\d{2}$/.test(g?.start_date || '') ? g.start_date : '',
          endDate: /^\d{4}-\d{2}-\d{2}$/.test(g?.end_date || '') ? g.end_date : '',
        }
      setData(got)
      setForm(next)
      setStart(next)
      if (creating && s) navigate(`${base}/grants/${encodeURIComponent(g?.display_id || s.grant_record_id)}${projectQuery}`, { replace: true })
    } catch (e) {
      setError(e.message)
      setData((d) => d || { ok: false })
    }
  }, [db, projectId, key, creating, navigate, base, projectQuery])

  useEffect(() => {
    if (!access.available || !db) return undefined
    let cancelled = false
    Promise.resolve().then(() => { if (!cancelled) load() })
    return () => { cancelled = true }
  }, [access.available, db, load])

  // New set-ups start in the organisation's currency (rule 68) until a currency is chosen.
  useEffect(() => {
    if (!creating || !orgCurrency || !start || start.grantCurrency) return
    let cancelled = false
    Promise.resolve().then(() => {
      if (cancelled) return
      setStart({ ...start, grantCurrency: orgCurrency, spendingCurrency: orgCurrency })
      setForm((f) => (f.grantCurrency ? f : { ...f, grantCurrency: orgCurrency, spendingCurrency: orgCurrency }))
    })
    return () => { cancelled = true }
  }, [creating, orgCurrency, start])

  const dirty = editing && start !== null && !sameForm(form, start)
  const { confirmDiscard } = useUnsavedChangesGuard(dirty, 'You have unsaved changes to this grant set-up.')

  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }))
  const people = useMemo(() => (data?.people || []).map((p) => ({ value: p.id, label: p.name })), [data])
  const templates = useMemo(() => (data?.templates || []).map((t) => ({ value: t.id, label: `${t.name} (every ${t.frequency_months} months)` })), [data])
  const grantOptions = useMemo(() => (data?.grant_options || []).map((g) => ({ value: g.id, label: [g.display_id, g.title].filter(Boolean).join(' — ') })), [data])
  const indicatorOptions = data?.indicator_options || []
  const chosenIndicator = (id) => form.indicators.find((i) => i.id === id)
  const toggleIndicator = (id) => setForm((f) => ({
    ...f,
    indicators: f.indicators.some((i) => i.id === id) ? f.indicators.filter((i) => i.id !== id) : [...f.indicators, { id, rollup: 'sum' }],
  }))
  const setRollup = (id, rollup) => setForm((f) => ({ ...f, indicators: f.indicators.map((i) => (i.id === id ? { ...i, rollup } : i)) }))
  const personName = (id) => data?.people?.find((p) => p.id === id)?.name || '—'
  const templateName = (id) => data?.templates?.find((t) => t.id === id)?.name || '—'
  const grant = data?.grant
  const setup = data?.setup
  const grantLabel = [grant?.display_id, grant?.title].filter(Boolean).join(' — ')

  const save = async () => {
    setError('')
    if (!form.grantId) { setError('Choose a grant.'); return }
    if (!form.templateId) { setError('Choose a report template.'); return }
    if (!form.startDate || !form.endDate) { setError('Enter the grant start and end dates.'); return }
    setBusy(true)
    try {
      const res = await api.saveSetup(db, projectId, setup?.id || null, {
        grant_record_id: form.grantId,
        template_id: form.templateId,
        grant_currency: form.grantCurrency,
        spending_currency: form.spendingCurrency,
        finance_approver: form.financeApprover || null,
        grant_manager: form.grantManager || null,
        start_date: form.startDate,
        end_date: form.endDate,
        first_period_start: form.firstPeriodStart || form.startDate,
        indicators: form.indicators,
      })
      // Editing keeps this component mounted on the view route: reload the saved set-up and periods.
      if (setup) await load()
      else setStart(form)
      const display = res.grant_display_id || res.grant_title
      showSuccess({
        recordId: display,
        operation: setup ? 'updated' : 'created',
        message: `Donor reporting is set up with ${res.periods} reporting period${res.periods === 1 ? '' : 's'}.`,
        onOk: () => navigate(`${base}/grants/${encodeURIComponent(res.grant_display_id || form.grantId)}${projectQuery}`, { replace: true }),
      })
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

  if (!access.loading && !access.available) return <div className="px-4 py-6 max-w-3xl mx-auto"><BackButton /><ModuleOff /></div>
  if (projectsLoading || (projectId && !data)) return <div className={`p-8 ${muted}`}>Loading…</div>
  if (!projectId) {
    return (
      <div className="px-4 py-6 max-w-3xl mx-auto">
        <BackButton />
        <ErrorLine message={projectError} />
        <p className={`text-sm ${muted}`}>Open this page from Donor reports with a project chosen.</p>
      </div>
    )
  }
  if (!creating && !setup) {
    return (
      <div className="px-4 py-6 max-w-3xl mx-auto">
        <BackButton />
        <ErrorLine message={error} />
        <p className={`text-sm ${muted}`}>This grant is not set up for donor reporting.</p>
      </div>
    )
  }

  const helpKeys = ['grant_record_id', 'template_id', 'grant_currency', 'spending_currency', 'finance_approver', 'grant_manager',
    'start_date', 'end_date', 'first_period_start'].map((c) => `${schema}.donor_grant_setups.${c}`)
    .concat(`${schema}.donor_grant_indicators.indicator_record_id`, `${schema}.donor_grant_indicators.rollup`)
  const title = creating ? 'Set up a grant for donor reporting' : (editing ? `Edit ${grantLabel}` : grantLabel)
  const periods = data?.periods || []

  const exportSections = [{
    title: 'Grant set-up',
    fields: [
      { key: 'grant', label: 'Grant', fact: true },
      { key: 'donor', label: 'Donor', fact: true },
      { key: 'template', label: 'Report template', fact: true },
      { key: 'currencies', label: 'Grant / spending currency', fact: true },
      { key: 'finance', label: 'Finance approver', fact: true },
      { key: 'manager', label: 'Grant manager', fact: true },
      { key: 'dates', label: 'Grant dates', fact: true },
      { key: 'indicators', label: 'Indicators', table: { headers: ['Indicator', 'How totals add up'], rows: form.indicators.map((i) => [indicatorOptions.find((o) => o.id === i.id)?.title || '', api.ROLLUP_LABELS[i.rollup]]) } },
      { key: 'periods', label: 'Reporting periods', table: { headers: ['Period', 'From', 'To', 'Due'], rows: periods.map((p) => [String(p.number), dates.date(p.start), dates.date(p.end), dates.date(p.due)]) } },
    ],
  }]
  const exportRecord = setup && {
    grant: grantLabel,
    donor: grant?.donor || '',
    template: templateName(setup.template_id),
    currencies: `${setup.grant_currency} / ${setup.spending_currency}`,
    finance: setup.finance_approver_name || '—',
    manager: setup.grant_manager_name || '—',
    dates: `${dates.date(setup.start_date)} – ${dates.date(setup.end_date)}`,
    indicators: form.indicators.map((i) => indicatorOptions.find((o) => o.id === i.id)?.title || '').join('\n'),
    periods: periods.map((p) => `${p.number}: due ${dates.date(p.due)}`).join('\n'),
  }

  return (
    <div className="text-gray-900 dark:text-gray-100 px-4 py-6">
      <div className="max-w-4xl mx-auto space-y-4">
        <BackButton label="Back to donor reports" />
        <PageTitle title={title} subtitle={chosen ? `${chosen.code ? `${chosen.code} — ` : ''}${chosen.name}` : ''}>
          {!editing && data?.can_manage && <button type="button" className={secondaryBtn} onClick={() => navigate(`edit${projectQuery}`)}>Edit</button>}
          {!editing && <ExportRecordMenu sections={exportSections} record={exportRecord} baseFilename={`Grant set-up ${grant?.display_id || ''}`.trim()} />}
        </PageTitle>
        <ErrorLine message={error} />
        <DetailAuditTabList activeTab={tab} onChange={setTab} detailsLabel="Set-up" />

        {tab === 'audit' && (setup ? (
          <AuditDetailsPanel description="Who set up or changed donor reporting for this grant.">
            <AuditCard title="Identity">
              <AuditField label="Grant" value={grantLabel} />
              <AuditField label="Donor" value={grant?.donor || '—'} />
            </AuditCard>
            <AuditCard title="Classification">
              <AuditField label="Template" value={setup.template_name || '—'} />
              <AuditField label="Status" value={setup.status === 'closed' ? 'Closed' : 'Active'} />
              <AuditField label="Project" value={chosen?.code || chosen?.name || '—'} />
            </AuditCard>
            <AuditCard title="Record history">
              <AuditField label="Set up by" value={setup.created_by || '—'} />
              <AuditField label="Set up" value={dates.when(setup.created_at)} />
              <AuditField label="Last changed by" value={setup.updated_by || '—'} />
              <AuditField label="Last changed" value={dates.when(setup.updated_at)} />
            </AuditCard>
          </AuditDetailsPanel>
        ) : <p className={`${panel} p-4 text-sm ${muted}`}>Audit details appear after this record is saved.</p>)}

        {tab === 'details' && (
          <FieldHelpScope helpKeys={helpKeys} formKey="donor-grant-setup">
            <fieldset disabled={!editing || busy} className={`${panel} p-4 grid gap-4 sm:grid-cols-2`}>
              <legend className="sr-only">Grant set-up</legend>
              <div className="sm:col-span-2">
                <FieldLabelWithHelp helpKey={`${schema}.donor_grant_setups.grant_record_id`} htmlFor="dr-grant" className="block text-sm font-medium mb-1" required listOptions={false}>Grant</FieldLabelWithHelp>
                {creating
                  ? <SelectField id="dr-grant" options={grantOptions} value={form.grantId} onChange={set('grantId')} placeholder="Choose a grant…" required />
                  : <p className="text-sm">{grantLabel}{grant?.donor ? ` · ${grant.donor}` : ''}</p>}
              </div>
              <div className="sm:col-span-2">
                <FieldLabelWithHelp helpKey={`${schema}.donor_grant_setups.template_id`} htmlFor="dr-template" className="block text-sm font-medium mb-1" required listOptions={false}>Report template</FieldLabelWithHelp>
                {editing
                  ? <SelectField id="dr-template" options={templates} value={form.templateId} onChange={set('templateId')} placeholder="Choose a template…" required />
                  : <p className="text-sm">{templateName(form.templateId)}</p>}
              </div>
              <div>
                <FieldLabelWithHelp helpKey={`${schema}.donor_grant_setups.grant_currency`} htmlFor="dr-gcur" className="block text-sm font-medium mb-1" required>Grant currency</FieldLabelWithHelp>
                <SelectField id="dr-gcur" options={currencyOptions} value={form.grantCurrency} onChange={set('grantCurrency')} placeholder="Choose…" forceSearchable required />
              </div>
              <div>
                <FieldLabelWithHelp helpKey={`${schema}.donor_grant_setups.spending_currency`} htmlFor="dr-scur" className="block text-sm font-medium mb-1" required>Spending currency</FieldLabelWithHelp>
                <SelectField id="dr-scur" options={currencyOptions} value={form.spendingCurrency} onChange={set('spendingCurrency')} placeholder="Choose…" forceSearchable required />
              </div>
              <div>
                <FieldLabelWithHelp helpKey={`${schema}.donor_grant_setups.finance_approver`} htmlFor="dr-fin" className="block text-sm font-medium mb-1" listOptions={false}>Finance approver</FieldLabelWithHelp>
                {editing
                  ? <SelectField id="dr-fin" options={[{ value: '', label: 'Not chosen (a PMO admin signs)' }, ...people]} value={form.financeApprover} onChange={set('financeApprover')} placeholder="Choose a person…" />
                  : <p className="text-sm">{personName(form.financeApprover)}</p>}
              </div>
              <div>
                <FieldLabelWithHelp helpKey={`${schema}.donor_grant_setups.grant_manager`} htmlFor="dr-mgr" className="block text-sm font-medium mb-1" listOptions={false}>Grant manager</FieldLabelWithHelp>
                {editing
                  ? <SelectField id="dr-mgr" options={[{ value: '', label: 'Not chosen' }, ...people]} value={form.grantManager} onChange={set('grantManager')} placeholder="Choose a person…" />
                  : <p className="text-sm">{personName(form.grantManager)}</p>}
              </div>
              <div>
                <FieldLabelWithHelp helpKey={`${schema}.donor_grant_setups.start_date`} htmlFor="dr-start" className="block text-sm font-medium mb-1" required>Grant start</FieldLabelWithHelp>
                <RegionalDateInput id="dr-start" value={form.startDate} onChange={set('startDate')} required />
              </div>
              <div>
                <FieldLabelWithHelp helpKey={`${schema}.donor_grant_setups.end_date`} htmlFor="dr-end" className="block text-sm font-medium mb-1" required>Grant end</FieldLabelWithHelp>
                <RegionalDateInput id="dr-end" value={form.endDate} min={form.startDate || undefined} onChange={set('endDate')} required />
              </div>
              <div>
                <FieldLabelWithHelp helpKey={`${schema}.donor_grant_setups.first_period_start`} htmlFor="dr-first" className="block text-sm font-medium mb-1">First reporting period starts</FieldLabelWithHelp>
                <RegionalDateInput id="dr-first" value={form.firstPeriodStart} min={form.startDate || undefined} max={form.endDate || undefined} onChange={set('firstPeriodStart')} />
                <p className={`text-xs mt-1 ${muted}`}>Leave empty to start on the grant start date.</p>
              </div>
            </fieldset>

            <section className={`${panel} p-4 space-y-3 mt-4`} aria-label="Indicators">
              <FieldLabelWithHelp helpKey={`${schema}.donor_grant_indicators.indicator_record_id`} htmlFor="dr-ind-0" className="text-sm font-semibold" listOptions={false}>
                Indicators reported to the donor ({form.indicators.length})
              </FieldLabelWithHelp>
              {indicatorOptions.length === 0 && <p className={`text-sm ${muted}`}>This project&apos;s Results Framework has no indicators yet.</p>}
              <ul className="divide-y divide-gray-100 dark:divide-gray-800">
                {indicatorOptions.map((o, idx) => {
                  const on = chosenIndicator(o.id)
                  return (
                    <li key={o.id} className="py-2 flex flex-wrap items-center justify-between gap-3 text-sm">
                      <label className="flex items-start gap-3 min-w-0" data-help="exempt">
                        <input id={`dr-ind-${idx}`} type="checkbox" className="h-4 w-4 mt-0.5" checked={Boolean(on)} disabled={!editing || busy} onChange={() => toggleIndicator(o.id)} />
                        <span className="min-w-0">
                          <span className="block">{[o.code, o.title].filter(Boolean).join(' — ')}</span>
                          <span className={`text-xs ${muted}`}>Target {api.num(o.target)}{o.unit ? ` ${o.unit}` : ''} · now {api.num(o.current)}</span>
                        </span>
                      </label>
                      {on && (
                        <div className="w-56">
                          {editing ? (
                            <>
                              <label htmlFor={`dr-roll-${idx}`} className="sr-only" data-help="exempt">How totals add up for {o.title}</label>
                              <SelectField id={`dr-roll-${idx}`} forceNative options={Object.entries(api.ROLLUP_LABELS).map(([value, label]) => ({ value, label }))} value={on.rollup} onChange={(v) => setRollup(o.id, v)} />
                            </>
                          ) : <span className={`text-xs ${muted}`}>{api.ROLLUP_LABELS[on.rollup]}</span>}
                        </div>
                      )}
                    </li>
                  )
                })}
              </ul>
              {editing && <p className={`text-xs ${muted}`}>The indicator&apos;s value in the Results Framework now is kept as its opening figure; each approved report adds to it.</p>}
            </section>

            {!creating && grant && (
              <section className={`${panel} p-4 space-y-3 mt-4`} aria-label="Budget lines">
                <h2 className="text-sm font-semibold">Budget lines from the Grant Register</h2>
                <dl className="grid gap-3 sm:grid-cols-3">
                  <Fact label="Amount awarded">{api.num(grant.amount_awarded)} {form.grantCurrency}</Fact>
                  <Fact label="Grant reference">{grant.grant_reference || '—'}</Fact>
                  <Fact label="Donor">{grant.donor || '—'}</Fact>
                </dl>
                <MiniTable
                  headers={['Budget line', `Budget (${form.grantCurrency})`, `Spent (${form.grantCurrency})`]}
                  rows={(grant.budget_lines || []).map((l) => [l.line, api.num(l.budget), api.num(l.spent)])}
                  numeric={[1, 2]}
                  empty="The grant has no budget lines. Add them in the Grant Register."
                />
              </section>
            )}

            {!creating && (
              <section className={`${panel} p-4 space-y-3 mt-4`} aria-label="Reporting periods">
                <h2 className="text-sm font-semibold">Reporting periods ({periods.length})</h2>
                <MiniTable
                  headers={['Period', 'From', 'To', 'Due', 'Status']}
                  rows={periods.map((p) => [String(p.number), dates.date(p.start), dates.date(p.end), dates.date(p.due),
                    <PeriodStatusChip key={p.id} row={{ period_status: p.status, report: p.has_report ? { status: 'draft' } : null, overdue: p.status === 'open' && p.due < new Date().toISOString().slice(0, 10) }} />])}
                />
              </section>
            )}
          </FieldHelpScope>
        )}

        {editing && tab === 'details' && (
          <div className="flex gap-2">
            <button type="button" className={primaryBtn} disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>
            <button type="button" className={secondaryBtn} disabled={busy} onClick={cancel}>Cancel</button>
          </div>
        )}
      </div>
      {modal}
    </div>
  )
}
