/**
 * v1372 — Donor Reports of a project (R1, R9): tabs Reports · Grant set-up · Calendar.
 * Platform /pm/reporting/donor-reports?projectId=<code> (rule 16.1) · Simulator /simulator/practice-donor-reports?projectId=
 * Reports and the calendar follow the reporting periods (newest period first for reports, earliest due first for the
 * calendar) — date sequences, an exception to rule 40.1 recorded in the plan (§5).
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { useSuccessModal } from '@nidus/shared/hooks/useSuccessModal'
import { useModuleAccess } from '@nidus/shared/hooks/useModuleAccess.js'
import { usePlatformProjectId } from '@nidus/shared/hooks/usePlatformProjectId.js'
import * as api from '@nidus/shared/donorReporting/donorService.js'
import SimpleRecordList from '../SimpleRecordList'
import SelectField from '../SelectField.jsx'
import RegionalDateInput from '../RegionalDateInput.jsx'
import ProjectPicker, { useMyProjects } from '../mobileApprovals/ProjectPicker.jsx'
import {
  ErrorLine, MODULE_CODE, ModuleOff, PageTitle, PeriodStatusChip, ReportStatusChip, muted, panel, primaryBtn, secondaryBtn,
  smallBtn, useDates,
} from './common.jsx'

const TABS = [
  { value: 'reports', label: 'Reports' },
  { value: 'grants', label: 'Grant set-up' },
  { value: 'calendar', label: 'Calendar' },
]

function TabBar({ value, onChange }) {
  return (
    <div role="tablist" aria-label="Donor reports" className="flex gap-1 border-b border-gray-200 dark:border-gray-700">
      {TABS.map((t) => (
        <button
          key={t.value}
          type="button"
          role="tab"
          aria-selected={value === t.value}
          onClick={() => onChange(t.value)}
          className={`px-3 py-2 text-sm font-medium border-b-2 -mb-px ${value === t.value
            ? 'border-blue-600 text-blue-700 dark:text-blue-300'
            : 'border-transparent text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'}`}
        >
          {t.label}
        </button>
      ))}
    </div>
  )
}

function DonorReportsBody({ preferredId = null }) {
  const { db, app } = useAppConfig()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const access = useModuleAccess(MODULE_CODE)
  const { projects, chosen, choose, error: projectError, loading: projectsLoading } = useMyProjects(access.available, preferredId, api.getMyProjects)
  const { showSuccess, modal } = useSuccessModal()
  const [state, setState] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [newGrant, setNewGrant] = useState('')
  const [moving, setMoving] = useState(null)
  const tab = TABS.some((t) => t.value === params.get('tab')) ? params.get('tab') : 'reports'
  const projectKey = chosen?.id
  const dates = useDates(app === 'simulator' ? null : projectKey)
  const base = api.donorBase(app)
  const projectQuery = chosen ? `?projectId=${encodeURIComponent(chosen.code || chosen.id)}` : ''

  const setTab = (value) => {
    const next = new URLSearchParams(params)
    next.set('tab', value)
    setParams(next, { replace: true })
  }

  const load = useCallback(async () => {
    if (!projectKey) { setState(null); return }
    setLoading(true)
    setError('')
    try {
      setState(await api.getProjectState(db, projectKey))
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }, [db, projectKey])

  useEffect(() => {
    if (!access.available || !db) return undefined
    let cancelled = false
    Promise.resolve().then(() => { if (!cancelled) load() })
    return () => { cancelled = true }
  }, [access.available, db, load])

  const openReport = async (row) => {
    if (row.report?.reference || row.report?.id) {
      navigate(api.reportPath(app, row.report.reference || row.report.id))
      return
    }
    setBusy(row.period_id)
    setError('')
    try {
      const res = await api.startReport(db, row.period_id)
      navigate(`${api.reportPath(app, res.reference || res.id)}/edit`)
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy('')
    }
  }

  const saveDue = async () => {
    setBusy(moving.period_id)
    setError('')
    try {
      await api.movePeriodDue(db, moving.period_id, moving.due)
      const label = `${moving.grant_title} — period ${moving.number}`
      setMoving(null)
      await load()
      showSuccess({ recordId: label, operation: 'updated', message: `The report is now due on ${dates.date(moving.due)}.` })
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy('')
    }
  }

  const periods = useMemo(() => state?.periods || [], [state])
  const reportRows = useMemo(() => periods.filter((p) => p.report).map((p) => ({ ...p, id: p.period_id })), [periods])
  const calendarRows = useMemo(() => [...periods].sort((a, b) => String(a.due).localeCompare(String(b.due))).map((p) => ({ ...p, id: p.period_id })), [periods])
  const grantRows = useMemo(() => (state?.grants || []).map((g) => ({ ...g, id: g.setup_id })), [state])
  const canManage = Boolean(state?.can_manage)

  const reportColumns = [
    { key: 'period', label: 'Period', primary: true, render: (r) => `${r.number}: ${dates.date(r.start)} – ${dates.date(r.end)}`, sortValue: (r) => -new Date(r.end).getTime() },
    { key: 'grant_title', label: 'Grant' },
    { key: 'reference', label: 'Reference', render: (r) => <span className="font-mono text-blue-600 dark:text-blue-400">{r.report?.reference || '—'}</span>, sortValue: (r) => r.report?.reference || '' },
    { key: 'version', label: 'Version', render: (r) => r.report?.version ?? '', sortValue: (r) => r.report?.version ?? 0 },
    { key: 'status', label: 'Status', render: (r) => <ReportStatusChip report={r.report} />, sortValue: (r) => api.reportStatus(r.report).label },
    { key: 'due', label: 'Due', render: (r) => dates.date(r.due), sortValue: (r) => r.due },
  ]

  const calendarColumns = [
    { key: 'due', label: 'Due', primary: true, render: (r) => dates.date(r.due), sortValue: (r) => r.due },
    { key: 'grant_title', label: 'Grant' },
    { key: 'period', label: 'Period', render: (r) => `${r.number}: ${dates.date(r.start)} – ${dates.date(r.end)}`, sortValue: (r) => r.start },
    { key: 'status', label: 'Status', render: (r) => <PeriodStatusChip row={r} />, sortValue: (r) => api.periodStatus(r).label },
    {
      key: 'actions',
      label: 'Actions',
      sortValue: () => '',
      render: (r) => (
        <span className="flex flex-wrap gap-1">
          <button type="button" className={smallBtn} disabled={busy === r.period_id} onClick={(e) => { e.stopPropagation(); openReport(r) }}>
            {r.report ? 'Open report' : 'Start report'}
          </button>
          {canManage && r.period_status === 'open' && (
            <button type="button" className={smallBtn} onClick={(e) => { e.stopPropagation(); setMoving({ ...r, due: r.due }) }}>Move due date</button>
          )}
        </span>
      ),
    },
  ]

  const grantColumns = [
    { key: 'title', label: 'Grant', primary: true, render: (r) => [r.display_id, r.title].filter(Boolean).join(' — ') },
    { key: 'donor', label: 'Donor' },
    { key: 'template_name', label: 'Template' },
    { key: 'currency', label: 'Currencies', render: (r) => (r.grant_currency === r.spending_currency ? r.grant_currency : `${r.grant_currency} / ${r.spending_currency}`), sortValue: (r) => r.grant_currency },
    { key: 'next_due', label: 'Next report due', render: (r) => dates.date(r.next_due), sortValue: (r) => r.next_due || '' },
    { key: 'overdue', label: 'Overdue', render: (r) => (r.overdue ? <span className="text-red-700 dark:text-red-300">{r.overdue}</span> : '0'), sortValue: (r) => r.overdue },
    { key: 'finance_approver', label: 'Finance approver' },
  ]

  const unsetOptions = (state?.unset_grants || []).map((g) => ({ value: g.display_id || g.id, label: [g.display_id, g.title].filter(Boolean).join(' — ') }))

  return (
    <div className="text-gray-900 dark:text-gray-100 px-4 py-6">
      <div className="max-w-6xl mx-auto space-y-4">
        <PageTitle title="Donor reports" subtitle="Reports to donors for each grant: results, spending, people reached and progress. Two sign-offs update the Grant Register and Results Framework.">
          {access.available && app === 'simulator' && <Link to={api.templatesBase(app)} className={secondaryBtn}>Report templates</Link>}
        </PageTitle>
        {!access.loading && !access.available && <ModuleOff />}
        <ErrorLine message={error || projectError} />
        {access.available && (
          <>
            <div className="max-w-md">
              <label htmlFor="dr-project" data-help="exempt" className="block text-sm font-medium mb-1">Project</label>
              {projectsLoading ? <p className={`text-sm ${muted}`}>Loading…</p> : (
                projects?.length
                  ? <ProjectPicker id="dr-project" projects={projects} value={chosen?.id} onChange={choose} />
                  : <p className={`text-sm ${muted}`}>You are not on any project with donor reporting.</p>
              )}
            </div>
            {chosen && (
              <>
                <TabBar value={tab} onChange={setTab} />
                {tab === 'reports' && (
                  <SimpleRecordList
                    pageId={`${app}-donor-reports`}
                    columns={reportColumns}
                    rows={reportRows}
                    loading={loading}
                    onRowClick={openReport}
                    emptyText={grantRows.length ? 'No reports started yet. Start one from the Calendar tab.' : 'No grants are set up yet. Set one up on the Grant set-up tab.'}
                    searchPlaceholder="Search reports…"
                    exportBaseName={`Donor reports ${chosen.code || ''}`.trim()}
                  />
                )}
                {tab === 'calendar' && (
                  <>
                    {moving && (
                      <div className={`${panel} p-4 flex flex-wrap items-end gap-3`}>
                        <div>
                          <label htmlFor="dr-move-due" className="block text-sm font-medium mb-1" data-help="exempt">
                            New due date for {moving.grant_title}, period {moving.number}
                          </label>
                          <RegionalDateInput id="dr-move-due" value={moving.due || ''} min={moving.end} onChange={(v) => setMoving((m) => ({ ...m, due: v }))} />
                        </div>
                        <button type="button" className={primaryBtn} disabled={!moving.due || busy === moving.period_id} onClick={saveDue}>Save due date</button>
                        <button type="button" className={secondaryBtn} onClick={() => setMoving(null)}>Cancel</button>
                      </div>
                    )}
                    <SimpleRecordList
                      pageId={`${app}-donor-calendar`}
                      columns={calendarColumns}
                      rows={calendarRows}
                      loading={loading}
                      emptyText="No reporting periods yet. Set up a grant first."
                      searchPlaceholder="Search periods…"
                      exportBaseName={`Donor reporting calendar ${chosen.code || ''}`.trim()}
                    />
                  </>
                )}
                {tab === 'grants' && (
                  <>
                    {canManage && (
                      <div className={`${panel} p-4 flex flex-wrap items-end gap-3`}>
                        <div className="min-w-[16rem] flex-1">
                          <label htmlFor="dr-new-grant" className="block text-sm font-medium mb-1" data-help="exempt">Set up a grant from the Grant Register</label>
                          {unsetOptions.length
                            ? <SelectField id="dr-new-grant" options={unsetOptions} value={newGrant} onChange={setNewGrant} placeholder="Choose a grant…" />
                            : <p className={`text-sm ${muted}`}>Every grant in this project&apos;s Grant Register is set up. Add grants in the Grant Register first.</p>}
                        </div>
                        {unsetOptions.length > 0 && (
                          <button type="button" className={primaryBtn} disabled={!newGrant} onClick={() => navigate(`${base}/grants/new${projectQuery}&grant=${encodeURIComponent(newGrant)}`)}>
                            Set up
                          </button>
                        )}
                      </div>
                    )}
                    <SimpleRecordList
                      pageId={`${app}-donor-grants`}
                      columns={grantColumns}
                      rows={grantRows}
                      loading={loading}
                      onRowClick={(r) => navigate(`${base}/grants/${encodeURIComponent(r.display_id || r.grant_record_id)}${projectQuery}`)}
                      emptyText="No grants are set up for donor reporting yet."
                      searchPlaceholder="Search grants…"
                      exportBaseName={`Donor reporting grants ${chosen.code || ''}`.trim()}
                    />
                  </>
                )}
              </>
            )}
          </>
        )}
      </div>
      {modal}
    </div>
  )
}

function PlatformDonorReports() {
  const { projectId } = usePlatformProjectId()
  return <DonorReportsBody preferredId={projectId} />
}

export default function DonorReportsPage() {
  const { app } = useAppConfig()
  return app === 'simulator' ? <DonorReportsBody /> : <PlatformDonorReports />
}
