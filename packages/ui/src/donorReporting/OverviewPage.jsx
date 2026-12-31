/**
 * v1372 — Donor reporting overview (R13, R15): every grant set up across the projects the person can see, with
 * reports due soon, overdue, waiting for sign-off and approved this quarter. The count cards filter the list
 * (rule 64). Platform PMO admins also see the organisation's settings (reminder days, spending note threshold,
 * days to submit), with the system defaults from Admin.
 * Platform /pmo/oversight/donor-reporting
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import { useUnsavedChangesGuard } from '@nidus/shared/context/UnsavedChangesContext'
import { useSuccessModal } from '@nidus/shared/hooks/useSuccessModal'
import { useModuleAccess } from '@nidus/shared/hooks/useModuleAccess.js'
import * as api from '@nidus/shared/donorReporting/donorService.js'
import SimpleRecordList from '../SimpleRecordList'
import DashboardStatCard from '../DashboardStatCard.jsx'
import FieldLabelWithHelp from '../FieldLabelWithHelp.jsx'
import {
  ErrorLine, MODULE_CODE, ModuleOff, PageTitle, Section, inputClass, muted, primaryBtn, secondaryBtn, useDates, useHelpSchema,
} from './common.jsx'

const FILTERS = [
  { key: 'due_soon', label: 'Due soon' },
  { key: 'overdue', label: 'Overdue' },
  { key: 'waiting', label: 'Waiting for sign-off' },
  { key: 'approved_quarter', label: 'Approved this quarter' },
]
const SETTING_FIELDS = [
  { key: 'reminder_days_before', label: 'Remind this many days before a report is due', min: 1, max: 60 },
  { key: 'variance_threshold_pct', label: 'Ask for a spending note when a line is this many points ahead of time', min: 1, max: 100 },
  { key: 'due_days_after_period', label: 'Days to submit after a period ends (when the template does not say)', min: 1, max: 120 },
]

function SettingsCard() {
  const { db } = useAppConfig()
  const schema = useHelpSchema()
  const { showSuccess, modal } = useSuccessModal()
  const [data, setData] = useState(null)
  const [form, setForm] = useState({})
  const [start, setStart] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      const got = await api.getSettings(db)
      const values = got.organisation || got.system || {}
      const next = Object.fromEntries(SETTING_FIELDS.map((f) => [f.key, values[f.key] ?? '']))
      setData(got)
      setForm(next)
      setStart(next)
    } catch {
      setData(false) // not a PMO admin: no settings card
    }
  }, [db])

  useEffect(() => {
    let cancelled = false
    Promise.resolve().then(() => { if (!cancelled) load() })
    return () => { cancelled = true }
  }, [load])

  const dirty = start !== null && JSON.stringify(form) !== JSON.stringify(start)
  useUnsavedChangesGuard(dirty, 'You have unsaved changes to the donor reporting settings.')
  if (!data) return null

  const save = async (values) => {
    setBusy(true)
    setError('')
    try {
      await api.setSettings(db, values)
      await load()
      showSuccess({ recordId: 'Donor reporting settings', operation: 'updated', message: values ? 'Your organisation\'s settings are saved.' : 'Your organisation now uses the system defaults.' })
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Section title="Settings for your organisation">
      <p className={`text-sm ${muted}`}>{data.organisation ? 'Your organisation uses its own values.' : 'Your organisation uses the system defaults.'}</p>
      <ErrorLine message={error} />
      <FieldHelpScope helpKeys={SETTING_FIELDS.map((f) => `public.donor_reporting_settings.${f.key}`)} formKey="donor-reporting-settings">
        <div className="grid gap-4 sm:grid-cols-3">
          {SETTING_FIELDS.map((f) => (
            <div key={f.key}>
              <FieldLabelWithHelp helpKey={`${schema === 'sim' ? 'public' : schema}.donor_reporting_settings.${f.key}`} htmlFor={`drs-${f.key}`} className="block text-sm font-medium mb-1" required>{f.label}</FieldLabelWithHelp>
              <input id={`drs-${f.key}`} type="number" min={f.min} max={f.max} step={1} className={inputClass} value={form[f.key] ?? ''} disabled={busy} onChange={(e) => setForm((v) => ({ ...v, [f.key]: e.target.value }))} />
              <p className={`text-xs mt-1 ${muted}`}>System default: {data.system?.[f.key] ?? '—'}</p>
            </div>
          ))}
        </div>
      </FieldHelpScope>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={primaryBtn} disabled={busy || !dirty} onClick={() => save(form)}>Save settings</button>
        {data.organisation && <button type="button" className={secondaryBtn} disabled={busy} onClick={() => save(null)}>Use system defaults</button>}
      </div>
      {modal}
    </Section>
  )
}

export default function OverviewPage() {
  const { db, app } = useAppConfig()
  const navigate = useNavigate()
  const access = useModuleAccess(MODULE_CODE)
  const dates = useDates(null)
  const [data, setData] = useState(null)
  const [filter, setFilter] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setData(await api.getOverview(db))
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }, [db])

  useEffect(() => {
    if (!access.available || !db) return undefined
    let cancelled = false
    Promise.resolve().then(() => { if (!cancelled) load() })
    return () => { cancelled = true }
  }, [access.available, db, load])

  const rows = useMemo(() => (data?.rows || []).map((r) => ({ ...r, id: r.setup_id })).filter((r) => !filter || Number(r[filter]) > 0), [data, filter])
  const columns = [
    { key: 'grant_title', label: 'Grant', primary: true, render: (r) => [r.grant_display_id, r.grant_title].filter(Boolean).join(' — ') },
    { key: 'donor', label: 'Donor' },
    { key: 'project', label: 'Project', render: (r) => r.project_code || r.project_name, sortValue: (r) => r.project_code || r.project_name },
    { key: 'next_due', label: 'Next due', render: (r) => dates.date(r.next_due), sortValue: (r) => r.next_due || '' },
    { key: 'due_soon', label: 'Due soon' },
    { key: 'overdue', label: 'Overdue', render: (r) => (r.overdue ? <span className="text-red-700 dark:text-red-300 font-medium">{r.overdue}</span> : '0'), sortValue: (r) => r.overdue },
    { key: 'waiting', label: 'Waiting' },
    { key: 'last_approved_at', label: 'Last approved', render: (r) => (r.last_approved_at ? dates.when(r.last_approved_at) : '—'), sortValue: (r) => r.last_approved_at || '' },
  ]

  return (
    <div className="text-gray-900 dark:text-gray-100 px-4 py-6">
      <div className="max-w-6xl mx-auto space-y-4">
        <PageTitle title="Donor reporting overview" subtitle="Every grant set up for donor reporting in the projects you can see." />
        {!access.loading && !access.available && <ModuleOff />}
        <ErrorLine message={error} />
        {access.available && (
          <>
            <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
              {FILTERS.map((f) => (
                <DashboardStatCard
                  key={f.key}
                  label={f.label}
                  value={data?.totals?.[f.key] ?? 0}
                  className={filter === f.key ? 'ring-2 ring-blue-500' : ''}
                  onClick={() => setFilter((v) => (v === f.key ? '' : f.key))}
                />
              ))}
            </div>
            {filter && (
              <p className={`text-sm ${muted}`}>
                Showing grants with reports {FILTERS.find((f) => f.key === filter)?.label.toLowerCase()}. <button type="button" className="underline" onClick={() => setFilter('')}>Show all</button>
              </p>
            )}
            <SimpleRecordList
              pageId={`${app}-donor-overview`}
              columns={columns}
              rows={rows}
              loading={loading}
              // The waiting (else newest) report opens on a page any role can use; a grant with no report yet opens the
              // project's calendar (v1740).
              onRowClick={(r) => navigate(r.report_ref ? api.reportPath(app, r.report_ref) : `${api.donorBase(app)}?projectId=${encodeURIComponent(r.project_code || r.project_id)}&tab=calendar`)}
              emptyText={filter ? 'No grants match this card.' : 'No grants are set up for donor reporting yet.'}
              searchPlaceholder="Search grants…"
              exportBaseName="Donor reporting overview"
            />
            {app !== 'simulator' && <SettingsCard />}
          </>
        )}
      </div>
    </div>
  )
}
