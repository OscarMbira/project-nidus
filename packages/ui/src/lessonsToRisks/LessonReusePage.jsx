/**
 * v1367 — PMO "Lesson Reuse" page (L8) with a Settings tab (L11).
 *   Reuse    — every lesson with how often it became a risk on another project, how often and why it was
 *              dismissed, and a "suggest promoting" flag at the organisation's threshold. Count cards filter
 *              the list (rule 64; an inbound ?filter=suggest_promote does the same). Promotion is a person's
 *              decision (PMO admin; Simulator: the learner).
 *   Settings — number of suggestions, minimum match, promotion threshold and the after-create notice for the
 *              organisation, over the Admin defaults. PMO admin edits; others read. Audit tab (rule 63.1),
 *              unsaved-changes guard (52), success modal (16), field help (76).
 * Platform /pmo/oversight/lesson-reuse · Simulator /simulator/pmo/oversight/lesson-reuse.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { BookOpen, Recycle, ThumbsDown, Award } from 'lucide-react'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { useModuleAccess } from '@nidus/shared/hooks/useModuleAccess'
import { useInitialFilterFromQuery } from '@nidus/shared/hooks/useInitialFilterFromQuery'
import { useRegionalFormatSettings } from '@nidus/shared/hooks/useRegionalFormatSettings'
import { useSuccessModal } from '@nidus/shared/hooks/useSuccessModal'
import { useUnsavedChangesGuard } from '@nidus/shared/context/UnsavedChangesContext'
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import { formatRegionalDate } from '@nidus/shared/utils/formatRegionalSettings'
import { formatRegionalDateTime } from '@nidus/shared/utils/registerDateTime'
import {
  REUSE_FILTERS,
  countReuse,
  filterReuse,
  getReuse,
  getSettings,
  isOftenDismissed,
  promoteLesson,
  saveSettings,
  shouldSuggestPromote,
  validateSettings,
} from '@nidus/shared/services/lessonsToRisksService'
import SimpleRecordList from '../SimpleRecordList'
import DashboardStatCard from '../DashboardStatCard'
import DetailAuditTabList from '../DetailAuditTabList'
import AuditDetailsPanel from '../AuditDetailsPanel'
import AuditCard from '../AuditCard'
import AuditField from '../AuditField'
import FieldLabelWithHelp from '../FieldLabelWithHelp'
import Modal from '../Modal'

const muted = 'text-gray-500 dark:text-gray-400'
const inputClass = 'w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 text-sm'
const primaryBtn = 'inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed'
const secondaryBtn = 'inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-100 text-sm hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50'

const FILTER_LABELS = {
  all: 'All lessons',
  reused: 'Used on other projects',
  often_dismissed: 'Often dismissed',
  suggest_promote: 'Suggest promoting',
}

const SETTING_FIELDS = ['max_suggestions', 'min_score', 'promote_threshold', 'prompt_after_create']

function ModuleOff() {
  return (
    <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-6 text-sm text-gray-700 dark:text-gray-300">
      Lessons to Risks is not switched on for your organisation. Ask your account owner about adding it to your plan.
    </div>
  )
}

function toForm(eff) {
  return {
    max_suggestions: String(eff?.max_suggestions ?? 10),
    min_score: String(eff?.min_score ?? 0.35),
    promote_threshold: String(eff?.promote_threshold ?? 3),
    prompt_after_create: eff?.prompt_after_create !== false,
  }
}

function SettingsTab({ db, app }) {
  const settingsFmt = useRegionalFormatSettings(null)
  const { showSuccess, modal } = useSuccessModal()
  const [data, setData] = useState(null)
  const [form, setForm] = useState(toForm(null))
  const [snapshot, setSnapshot] = useState(JSON.stringify(toForm(null)))
  const [sub, setSub] = useState('details')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const dirty = JSON.stringify(form) !== snapshot
  useUnsavedChangesGuard(dirty)
  const table = app === 'simulator' ? 'sim' : 'public'
  const keys = SETTING_FIELDS.map((f) => `${table}.lessons_to_risks_settings.${f}`)

  const apply = (d) => {
    setData(d)
    const f = toForm(d?.effective)
    setForm(f)
    setSnapshot(JSON.stringify(f))
  }

  useEffect(() => {
    let cancelled = false
    getSettings(db).then((d) => { if (!cancelled) apply(d) }).catch((e) => { if (!cancelled) setError(e.message) })
    return () => { cancelled = true }
  }, [db])

  const canEdit = Boolean(data?.can_edit)
  const set = (k, v) => setForm((cur) => ({ ...cur, [k]: v }))

  const save = async (inherit = false) => {
    setError('')
    if (!inherit) {
      const problem = validateSettings(form)
      if (problem) {
        setError(problem)
        return
      }
    }
    setSaving(true)
    try {
      const d = await saveSettings(db, form, { inherit })
      apply(d)
      showSuccess({
        recordId: 'Lessons to Risks settings',
        subject: 'settings',
        operation: inherit ? 'deleted' : 'updated',
        message: inherit ? 'Your organisation now uses the default values.' : 'Your organisation settings are saved.',
      })
    } catch (e) {
      setError(e.message)
    } finally {
      setSaving(false)
    }
  }

  const org = data?.organisation
  return (
    <FieldHelpScope helpKeys={keys}>
      <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-4 space-y-4">
        <DetailAuditTabList activeTab={sub} onChange={setSub} detailsLabel="Settings" ariaLabel="Settings sections" />
        {sub === 'audit' ? (
          org ? (
            <AuditDetailsPanel>
              <AuditCard title="Identity"><AuditField label="Record" value="Organisation settings for Lessons to Risks" /></AuditCard>
              <AuditCard title="Classification"><AuditField label="Source" value="Organisation (over the defaults)" /></AuditCard>
              <AuditCard title="Record history">
                <AuditField label="Created" value={org.created_at ? formatRegionalDateTime(org.created_at, settingsFmt) : '—'} />
                <AuditField label="Last updated" value={org.updated_at ? formatRegionalDateTime(org.updated_at, settingsFmt) : '—'} />
                <AuditField label="Updated by" value={org.updated_by_name || '—'} />
              </AuditCard>
            </AuditDetailsPanel>
          ) : (
            <p className="text-sm text-gray-700 dark:text-gray-200 py-4">Audit details appear after this record is saved. Your organisation uses the default values.</p>
          )
        ) : (
          <div className="space-y-4 text-gray-900 dark:text-gray-100">
            <p className={`text-sm ${muted}`}>
              {org ? 'Your organisation has its own values.' : 'Your organisation uses the default values set by the system administrator.'}
              {!canEdit && ' Only a PMO admin can change them.'}
            </p>
            <fieldset disabled={!canEdit || saving} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <FieldLabelWithHelp helpKey={keys[0]} htmlFor="ltr-max" required>Number of suggestions</FieldLabelWithHelp>
                <input id="ltr-max" type="number" min="1" max="50" step="1" className={inputClass} value={form.max_suggestions} onChange={(e) => set('max_suggestions', e.target.value)} />
                <p className={`text-xs mt-1 ${muted}`}>Default {data?.defaults?.max_suggestions ?? '—'}</p>
              </div>
              <div>
                <FieldLabelWithHelp helpKey={keys[1]} htmlFor="ltr-min" required>Minimum match (0 to 1)</FieldLabelWithHelp>
                <input id="ltr-min" type="number" min="0" max="1" step="0.05" className={inputClass} value={form.min_score} onChange={(e) => set('min_score', e.target.value)} />
                <p className={`text-xs mt-1 ${muted}`}>Default {data?.defaults?.min_score ?? '—'}</p>
              </div>
              <div>
                <FieldLabelWithHelp helpKey={keys[2]} htmlFor="ltr-threshold" required>Suggest promoting after (projects)</FieldLabelWithHelp>
                <input id="ltr-threshold" type="number" min="1" max="100" step="1" className={inputClass} value={form.promote_threshold} onChange={(e) => set('promote_threshold', e.target.value)} />
                <p className={`text-xs mt-1 ${muted}`}>Default {data?.defaults?.promote_threshold ?? '—'}</p>
              </div>
              <div>
                <FieldLabelWithHelp helpKey={keys[3]} htmlFor="ltr-prompt">Notice after a project is created</FieldLabelWithHelp>
                <label className="inline-flex items-center gap-2 text-sm mt-2" data-help="exempt">
                  <input id="ltr-prompt" type="checkbox" checked={form.prompt_after_create} onChange={(e) => set('prompt_after_create', e.target.checked)} />
                  Show it
                </label>
                <p className={`text-xs mt-1 ${muted}`}>Default {data?.defaults?.prompt_after_create === false ? 'off' : 'on'}</p>
              </div>
            </fieldset>
            {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
            {canEdit && (
              <div className="flex flex-wrap gap-2">
                <button type="button" className={primaryBtn} onClick={() => save(false)} disabled={saving || !dirty}>{saving ? 'Saving…' : 'Save settings'}</button>
                {org && <button type="button" className={secondaryBtn} onClick={() => save(true)} disabled={saving}>Use the default values</button>}
              </div>
            )}
          </div>
        )}
        {modal}
      </div>
    </FieldHelpScope>
  )
}

export default function LessonReusePage() {
  const { db, app } = useAppConfig()
  const { available, loading: accessLoading } = useModuleAccess('lessons_to_risks')
  const initial = useInitialFilterFromQuery(['filter', 'tab'])
  const settingsFmt = useRegionalFormatSettings(null)
  const { showSuccess, modal } = useSuccessModal()
  const [tab, setTab] = useState(initial.tab === 'settings' ? 'settings' : 'reuse')
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState(REUSE_FILTERS.includes(initial.filter) ? initial.filter : 'all')
  const [promoting, setPromoting] = useState(null)
  const [promoteNote, setPromoteNote] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    if (!available) return
    // No synchronous state change before the first await (react-hooks/set-state-in-effect).
    try {
      setData(await getReuse(db))
      setError('')
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }, [db, available])

  useEffect(() => { load() }, [load])

  const rows = data?.rows || []
  const threshold = Number(data?.promote_threshold) || 3
  const counts = useMemo(() => countReuse(rows, threshold), [rows, threshold])
  const visible = useMemo(() => filterReuse(rows, filter, threshold), [rows, filter, threshold])
  const canPromote = Boolean(data?.can_promote)

  const confirmPromote = async () => {
    setBusy(true)
    try {
      await promoteLesson(db, promoting.lesson_ref, promoteNote)
      const ref = promoting.lesson_ref
      setPromoting(null)
      await load()
      showSuccess({ recordId: ref, subject: 'lesson', operation: 'updated', message: 'The lesson is promoted and now ranks higher in suggestions.' })
    } catch (e) {
      setError(e.message)
      setPromoting(null)
    } finally {
      setBusy(false)
    }
  }

  const columns = useMemo(() => [
    { key: 'title', label: 'Lesson', primary: true },
    { key: 'lesson_ref', label: 'ID', render: (r) => <span className="font-mono text-blue-600 dark:text-blue-400">{r.lesson_ref}</span> },
    { key: 'source_project_name', label: 'From' },
    { key: 'kind', label: 'Type', sortValue: (r) => (r.kind === 'tip' ? 'Tip' : 'Risk'), render: (r) => (r.kind === 'tip' ? 'Tip' : 'Risk') },
    { key: 'used_on', label: 'Used on (projects)', sortValue: (r) => Number(r.used_on) || 0 },
    { key: 'dismissed', label: 'Dismissed', sortValue: (r) => Number(r.dismissed) || 0 },
    {
      key: 'reasons', label: 'Dismiss reasons',
      sortValue: (r) => `${r.not_relevant || 0}/${r.already_covered || 0}/${r.other || 0}`,
      render: (r) => (Number(r.dismissed) ? `Not relevant ${r.not_relevant || 0} · Already covered ${r.already_covered || 0} · Other ${r.other || 0}` : '—'),
    },
    { key: 'last_used_at', label: 'Last used', sortValue: (r) => r.last_used_at || '', render: (r) => (r.last_used_at ? formatRegionalDate(r.last_used_at, settingsFmt) : '—') },
    {
      key: 'status', label: 'Status',
      sortValue: (r) => (r.promoted ? 'Promoted' : shouldSuggestPromote(r, threshold) ? 'Suggest promoting' : isOftenDismissed(r) ? 'Often dismissed' : ''),
      render: (r) => {
        if (r.promoted) return <span className="inline-block rounded-full border px-2 py-0.5 text-xs bg-green-100 text-green-800 border-green-200 dark:bg-green-900/40 dark:text-green-200 dark:border-green-800">Promoted</span>
        if (shouldSuggestPromote(r, threshold)) return <span className="inline-block rounded-full border px-2 py-0.5 text-xs bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-900/40 dark:text-blue-200 dark:border-blue-800">Suggest promoting</span>
        if (isOftenDismissed(r)) return <span className="inline-block rounded-full border px-2 py-0.5 text-xs bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-900/40 dark:text-amber-200 dark:border-amber-800">Often dismissed</span>
        return '—'
      },
    },
    ...(canPromote ? [{
      key: 'actions', label: 'Actions', sortValue: () => '',
      render: (r) => (r.promoted || r.source === 'library' ? '—' : (
        <button type="button" className="px-2 py-1 rounded text-xs font-medium border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700"
          onClick={(e) => { e.stopPropagation(); setPromoting(r); setPromoteNote('') }}>
          Promote
        </button>
      )),
    }] : []),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [settingsFmt, threshold, canPromote])

  const cards = [
    { key: 'all', icon: BookOpen, value: counts.all },
    { key: 'reused', icon: Recycle, value: counts.reused },
    { key: 'often_dismissed', icon: ThumbsDown, value: counts.often_dismissed },
    { key: 'suggest_promote', icon: Award, value: counts.suggest_promote },
  ]

  return (
    <div className="text-gray-900 dark:text-gray-100 px-4 py-6">
      <div className="max-w-7xl mx-auto space-y-4">
        <div>
          <h1 className="text-xl font-semibold text-gray-900 dark:text-white">Lesson Reuse</h1>
          <p className={`text-sm ${muted}`}>
            {app === 'simulator'
              ? 'How your practice lessons and the example lessons were used on your practice projects.'
              : 'How each lesson was used on other projects, how often it was dismissed and why, and which lessons are worth promoting.'}
          </p>
        </div>
        {accessLoading && <p className={`text-sm ${muted}`}>Loading…</p>}
        {!accessLoading && !available && <ModuleOff />}
        {available && (
          <>
            <DetailAuditTabList
              activeTab={tab}
              onChange={setTab}
              tabs={[{ value: 'reuse', label: 'Lesson reuse' }, { value: 'settings', label: 'Settings' }]}
              ariaLabel="Lesson Reuse sections"
            />
            {tab === 'settings' ? (
              <SettingsTab db={db} app={app} />
            ) : (
              <>
                {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  {cards.map((c) => (
                    <DashboardStatCard
                      key={c.key}
                      label={FILTER_LABELS[c.key]}
                      value={c.value}
                      icon={c.icon}
                      onClick={() => setFilter(c.key)}
                      borderClassName={filter === c.key ? 'border-blue-500 dark:border-blue-400' : undefined}
                    />
                  ))}
                </div>
                {filter !== 'all' && (
                  <p className="text-sm">
                    Showing: <strong>{FILTER_LABELS[filter]}</strong>{' '}
                    <button type="button" className="text-blue-700 dark:text-blue-300 hover:underline" onClick={() => setFilter('all')}>Show all</button>
                  </p>
                )}
                <p className={`text-xs ${muted}`}>A lesson is suggested for promotion once it has become a risk on {threshold} or more projects.</p>
                <SimpleRecordList
                  pageId={`lesson-reuse-${app}`}
                  columns={columns}
                  rows={visible}
                  loading={loading}
                  emptyText={rows.length ? 'No lessons match this filter.' : 'No lessons yet.'}
                  searchPlaceholder="Search lessons…"
                  exportBaseName="Lesson reuse"
                  rowKey={(r) => `${r.source}-${r.lesson_id}`}
                />
              </>
            )}
          </>
        )}
        <Modal
          isOpen={Boolean(promoting)}
          onClose={() => !busy && setPromoting(null)}
          title="Promote this lesson"
          size="md"
          footer={(
            <div className="flex justify-end gap-2">
              <button type="button" className={secondaryBtn} onClick={() => setPromoting(null)} disabled={busy}>Cancel</button>
              <button type="button" className={primaryBtn} onClick={confirmPromote} disabled={busy}>{busy ? 'Promoting…' : 'Promote'}</button>
            </div>
          )}
        >
          <FieldHelpScope helpKeys={app === 'simulator' ? [] : ['public.corporate_lessons_repository.applicability_notes']}>
            <div className="space-y-3 text-gray-900 dark:text-gray-100">
              <p className="text-sm">
                <strong>{promoting?.title}</strong> will be shared as an organisation lesson and rank higher when lessons are suggested.
              </p>
              {app !== 'simulator' && (
                <div>
                  <FieldLabelWithHelp helpKey="public.corporate_lessons_repository.applicability_notes" htmlFor="ltr-promote-note">When this lesson applies</FieldLabelWithHelp>
                  <textarea id="ltr-promote-note" rows={3} maxLength={1000} className={inputClass} value={promoteNote} onChange={(e) => setPromoteNote(e.target.value)} />
                </div>
              )}
            </div>
          </FieldHelpScope>
        </Modal>
        {modal}
      </div>
    </div>
  )
}
