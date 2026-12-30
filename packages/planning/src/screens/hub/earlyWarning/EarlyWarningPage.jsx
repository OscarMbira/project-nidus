/**
 * v1365 — project "Early Warning" page (E6 (1)): the project's level, its warnings with reason and next
 * step, every signal with its trend, and the thresholds tab. "Check now" (5 a day, E8) and an optional
 * AI "Explain" (E3; hidden when AI is off for the organisation).
 * Platform /pm/planning/early-warning · Simulator /simulator/pm/planning/early-warning (with learning tips, E9)
 * · Planner /app/planning/early-warning (schedule and activity signals only).
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { RefreshCw, Sparkles, Lightbulb } from 'lucide-react'
import { usePlanning } from '@nidus/planning/context/PlanningContext.jsx'
import { usePlanningProjectId } from '../../../hooks/usePlanningProjectId.js'
import SimpleRecordList from '@nidus/ui/SimpleRecordList'
import RowActionButton from '@nidus/ui/RowActionButton'
import EarlyWarningBadge from '@nidus/ui/EarlyWarningBadge'
import DetailAuditTabList from '@nidus/ui/DetailAuditTabList'
import { useRegionalFormatSettings } from '@nidus/shared/hooks/useRegionalFormatSettings'
import { AiBlockedError, callAiFunction, getAiStatus } from '@nidus/shared/services/askNidusService'
import { platformDb } from '@nidus/supabase'
import {
  buildExplainFindings,
  checkNow,
  formatSignalValue,
  getProjectSummary,
  getTrends,
  groupTrends,
  levelClasses,
  levelLabel,
  resultLabel,
  warningPath,
} from '@nidus/shared/services/earlyWarningService'
import TrendChart from './TrendChart.jsx'
import ThresholdsEditor from './ThresholdsEditor.jsx'
import {
  ErrorNotice, GROUP_LABELS, ModuleOffNotice, card, fmtDate, fmtDateTime, muted, primaryBtn, secondaryBtn,
  useEarlyWarningAccess, useEarlyWarningDb,
} from './earlyWarningCommon.jsx'

const TABS = [
  { value: 'warnings', label: 'Warnings' },
  { value: 'signals', label: 'Signals & trends' },
  { value: 'thresholds', label: 'Thresholds' },
]

export default function EarlyWarningPage() {
  const { isSim, basePath, ProjectBar } = usePlanning()
  const projectRef = usePlanningProjectId()
  const navigate = useNavigate()
  const { db, app } = useEarlyWarningDb()
  const { available, loading: accessLoading } = useEarlyWarningAccess()
  const [summary, setSummary] = useState(null)
  const [trends, setTrends] = useState({})
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [checking, setChecking] = useState(false)
  const [tab, setTab] = useState('warnings')
  const [aiAllowed, setAiAllowed] = useState(false)
  const [explaining, setExplaining] = useState(false)
  const [explanation, setExplanation] = useState(null)
  const settings = useRegionalFormatSettings(summary?.project?.id && !isSim ? summary.project.id : null)

  const load = useCallback(async () => {
    if (!projectRef || !available) return
    try {
      const [s, t] = await Promise.all([getProjectSummary(db, projectRef), getTrends(db, projectRef, 56)])
      setError('')
      setSummary(s)
      setTrends(groupTrends(t))
    } catch (e) {
      setError(e.message)
      setSummary(null)
    } finally {
      setLoading(false)
    }
  }, [db, projectRef, available])

  useEffect(() => {
    if (!projectRef || !available) return undefined
    let cancelled = false
    Promise.all([getProjectSummary(db, projectRef), getTrends(db, projectRef, 56)])
      .then(([s, t]) => { if (!cancelled) { setError(''); setSummary(s); setTrends(groupTrends(t)) } })
      .catch((e) => { if (!cancelled) { setError(e.message); setSummary(null) } })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [db, projectRef, available])

  useEffect(() => {
    let cancelled = false
    if (!available) return undefined
    getAiStatus(platformDb).then((s) => { if (!cancelled) setAiAllowed(Boolean(s?.allowed)) }).catch(() => {})
    return () => { cancelled = true }
  }, [available])

  const runCheck = async () => {
    setChecking(true)
    setError('')
    try {
      const s = await checkNow(db, projectRef)
      setSummary(s)
      setTrends(groupTrends(await getTrends(db, projectRef, 56)))
      setExplanation(null)
    } catch (e) {
      setError(e.message)
    } finally {
      setChecking(false)
    }
  }

  const explain = async () => {
    setExplaining(true)
    try {
      const res = await callAiFunction(db, 'ai-insights', { app, findings: buildExplainFindings(summary) })
      setExplanation(res?.bullets || [])
    } catch (e) {
      if (e instanceof AiBlockedError) setAiAllowed(false)
      setError(e.message)
    } finally {
      setExplaining(false)
    }
  }

  const projectCode = summary?.project?.code || projectRef
  const columns = useMemo(() => [
    { key: 'display_id', label: 'ID', render: (r) => <span className="font-mono text-blue-600 dark:text-blue-400">{r.display_id || '—'}</span> },
    { key: 'signal_label', label: 'Signal', primary: true },
    {
      key: 'level', label: 'Level', sortValue: (r) => levelLabel(r.level),
      render: (r) => <span className={`inline-block rounded-full border px-2 py-0.5 text-xs ${levelClasses(r.level)}`}>{levelLabel(r.level)}</span>,
    },
    { key: 'reason', label: 'Reason' },
    { key: 'next_step', label: 'Next step' },
    { key: 'opened_on', label: 'Opened', sortValue: (r) => r.opened_on, render: (r) => fmtDate(r.opened_on, settings) },
    {
      key: 'state', label: 'Status',
      sortValue: (r) => (r.closed_on ? 'Closed' : r.acknowledged_at ? 'Acknowledged' : 'Open'),
    },
    {
      key: 'actions', label: 'Actions', sortValue: () => '',
      render: (r) => (
        <RowActionButton variant="view" label={`View warning ${r.display_id || ''}`.trim()}
          onClick={(e) => { e?.stopPropagation?.(); navigate(warningPath(basePath, r, projectCode)) }} />
      ),
    },
  ], [settings, navigate, basePath, projectCode])

  if (accessLoading) return <div className="px-4 py-6 text-sm text-gray-500 dark:text-gray-400">Loading…</div>

  return (
    <div className="text-gray-900 dark:text-gray-100 px-4 py-6">
      <div className="max-w-6xl mx-auto space-y-4">
        <div>
          <h1 className="text-xl font-semibold text-gray-900 dark:text-white">Early Warning</h1>
          <p className={`text-sm ${muted}`}>Signs that the project is drifting, checked every night and whenever you press Check now.</p>
        </div>
        <ProjectBar isSim={isSim} />
        {!available && <ModuleOffNotice />}
        {available && !projectRef && <p className="text-sm text-amber-700 dark:text-amber-300">Select a project.</p>}
        <ErrorNotice message={error} />

        {available && projectRef && summary && (
          <>
            <section className={`${card} p-4 flex flex-wrap items-center justify-between gap-4`}>
              <div className="space-y-1">
                <div className="flex items-center gap-3">
                  {summary.level === 'not_checked'
                    ? <span className={`inline-block rounded-full border px-3 py-1 text-sm ${levelClasses('not_checked')}`}>Not checked yet</span>
                    : <EarlyWarningBadge level={summary.level} size="md" />}
                  <span className="font-medium">{summary.project?.name}</span>
                </div>
                <p className={`text-xs ${muted}`}>
                  Last checked {fmtDateTime(summary.last_checked_at, settings)}
                  {summary.level_changed_at && ` · level since ${fmtDate(summary.level_changed_at, settings)}`}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {summary.can_manage && (
                  <button type="button" className={primaryBtn} onClick={runCheck}
                    disabled={checking || !summary.checks_left || !summary.project?.active}
                    title={summary.project?.active ? undefined : 'Closed, on-hold and archived projects are not checked'}>
                    <RefreshCw className={`h-4 w-4 ${checking ? 'animate-spin' : ''}`} aria-hidden="true" />
                    {checking ? 'Checking…' : `Check now (${summary.checks_left} left today)`}
                  </button>
                )}
                {aiAllowed && (
                  <button type="button" className={secondaryBtn} onClick={explain} disabled={explaining || loading}>
                    <Sparkles className="h-4 w-4" aria-hidden="true" />
                    {explaining ? 'Explaining…' : 'Explain'}
                  </button>
                )}
              </div>
            </section>

            {explanation && (
              <section className={`${card} p-4`} aria-live="polite">
                <h2 className="text-sm font-semibold mb-2">Summary (AI)</h2>
                <ul className="list-disc pl-5 space-y-1 text-sm text-gray-800 dark:text-gray-200">
                  {explanation.map((b, i) => <li key={i}>{b}</li>)}
                </ul>
                <p className={`mt-2 text-xs ${muted}`}>Written by AI from the warnings above. Levels and warnings never depend on it.</p>
              </section>
            )}

            <DetailAuditTabList activeTab={tab} onChange={setTab} tabs={TABS} ariaLabel="Early warning sections" />

            {tab === 'warnings' && (
              <SimpleRecordList
                pageId={`early-warning-${isSim ? 'sim' : 'pub'}`}
                columns={columns}
                rows={summary.warnings || []}
                loading={loading}
                emptyText="No warnings in the last 30 days."
                searchPlaceholder="Search warnings…"
                exportBaseName={`Early warnings ${projectCode || ''}`.trim()}
                onRowClick={(r) => navigate(warningPath(basePath, r, projectCode))}
              />
            )}

            {tab === 'signals' && (
              <div className="space-y-4">
                {['schedule', 'risk', 'cost', 'activity'].filter((g) => (summary.signals || []).some((s) => s.group === g)).map((g) => (
                  <section key={g} className="space-y-2">
                    <h2 className="text-sm font-semibold">{GROUP_LABELS[g]}</h2>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {summary.signals.filter((s) => s.group === g).map((s) => (
                        <article key={s.signal_code} className={`${card} p-4 space-y-2`}>
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <h3 className="font-medium">{s.label}</h3>
                              <p className={`text-xs ${muted}`}>{s.description}</p>
                            </div>
                            <span className={`shrink-0 rounded-full border px-2 py-0.5 text-xs ${levelClasses(s.result)}`}>{resultLabel(s.result)}</span>
                          </div>
                          {s.result === 'not_measured' && <p className="text-xs text-gray-700 dark:text-gray-300">{s.hint}</p>}
                          {!['not_measured', 'off', 'not_checked'].includes(s.result) && (
                            <p className="text-sm">
                              Now: <strong>{formatSignalValue(s.value, s.unit)}</strong>
                              <span className={`ml-2 text-xs ${muted}`}>
                                Watch {s.comparison === 'gte' ? '≥' : s.comparison === 'lt' ? '<' : '≤'} {formatSignalValue(s.watch, s.unit)}
                                {s.at_risk != null && ` · At risk ${s.comparison === 'gte' ? '≥' : s.comparison === 'lt' ? '<' : '≤'} ${formatSignalValue(s.at_risk, s.unit)}`}
                              </span>
                            </p>
                          )}
                          {s.result !== 'off' && (
                            <TrendChart points={trends[s.signal_code] || []} label={s.label} formatValue={(v) => formatSignalValue(v, s.unit)} />
                          )}
                          {isSim && s.tip && (
                            <p className="flex gap-2 text-xs text-gray-700 dark:text-gray-300 bg-blue-50 dark:bg-blue-900/20 rounded-md p-2">
                              <Lightbulb className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-300" aria-hidden="true" />
                              <span><strong>What a PM would do:</strong> {s.tip}</span>
                            </p>
                          )}
                        </article>
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            )}

            {tab === 'thresholds' && (
              <ThresholdsEditor scope="project" projectRef={projectCode} onSaved={load} />
            )}
          </>
        )}
      </div>
    </div>
  )
}
