/**
 * v1373 — Training team (Simulator): the page a team owner or instructor works from (T1–T5, T7, T13, T15).
 * /simulator/practice-training-team[?team=<id>&tab=cohorts|learners|assignments|seats|confirm][&paid=<reference>]
 * Teams have no display ID or other unique name, so the team id is in the address (rule 16.3 allows it).
 * Someone with no team sees what teams are and a Buy team seats button; a learner is pointed to My training.
 */
import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import { useSuccessModal } from '@nidus/shared/hooks/useSuccessModal'
import * as api from '@nidus/shared/simTraining/trainingService.js'
import SimpleRecordList from '../SimpleRecordList'
import SelectField from '../SelectField.jsx'
import FieldLabelWithHelp from '../FieldLabelWithHelp.jsx'
import RowActionButton from '../RowActionButton.jsx'
import { useConfirmDialog } from '../ConfirmDialog.jsx'
import {
  ErrorLine, MiniTable, ModuleOff, PageTitle, Section, SeatChip, TabBar, TeamChip, inputClass, muted, panel, primaryBtn,
  secondaryBtn, smallBtn, useDates, useHelpSchema, useTrainingLoad,
} from './common.jsx'

function NoTeam({ data }) {
  const min = data?.settings?.min_seats
  return (
    <div className="space-y-4">
      <div className={`${panel} p-6 space-y-3 text-sm text-gray-700 dark:text-gray-300`}>
        <p>
          A training team lets you buy Simulator seats for a group of learners, put them in cohorts, set them learning
          paths and scenarios with due dates, and see their results and competencies in one place.
        </p>
        <p>Seats are paid per learner, monthly or yearly{min ? `, from ${min} seats` : ''}.</p>
        <Link to={api.buyPath()} className={`${primaryBtn} w-fit`}>Buy team seats</Link>
      </div>
      {(data?.my_seats || []).length > 0 && (
        <div className={`${panel} p-4 text-sm text-gray-700 dark:text-gray-300`}>
          You are a learner on {data.my_seats.map((s) => s.team_name).join(', ')}.{' '}
          <Link to={api.myTrainingPath()} className="text-blue-600 dark:text-blue-400 underline">Open My training</Link>
        </div>
      )}
    </div>
  )
}

/** One waiting certificate request with a mandatory comment before Confirm or Return (rule 53). */
function RequestRow({ request, dates, onDecide, busy }) {
  const [comment, setComment] = useState('')
  const blank = !comment.trim()
  return (
    <li className="rounded-lg border border-gray-200 dark:border-gray-700 p-3 space-y-2">
      <div className="text-sm text-gray-900 dark:text-gray-100">
        <span className="font-medium">{request.learner_name || '—'}</span> · {request.certificate || request.template_code}
        {request.cohort_name && <span className={muted}> · {request.cohort_name}</span>}
      </div>
      <div className={`text-xs ${muted}`}>
        Asked {dates.when(request.created_at)} · best score {api.scoreText(request.score)}
        {request.competence && ` · ${api.competenceSummary(request.competence)}`}
      </div>
      <label data-help="exempt" htmlFor={`req-${request.id}`} className="block text-xs font-medium text-gray-700 dark:text-gray-300">Comment (required)</label>
      <textarea id={`req-${request.id}`} rows={2} maxLength={1000} className={inputClass} value={comment} onChange={(e) => setComment(e.target.value)} />
      <div className="flex gap-2">
        <button type="button" className={primaryBtn} disabled={blank || busy} onClick={() => onDecide(request, true, comment.trim())}>Confirm certificate</button>
        <button type="button" className={secondaryBtn} disabled={blank || busy} onClick={() => onDecide(request, false, comment.trim())}>Return to learner</button>
      </div>
    </li>
  )
}

export default function TrainingTeamPage() {
  const { db } = useAppConfig()
  const navigate = useNavigate()
  const schema = useHelpSchema()
  const dates = useDates(null)
  const [params, setParams] = useSearchParams()
  const { showSuccess, modal } = useSuccessModal()
  const { confirm, dialog } = useConfirmDialog()
  const mine = useTrainingLoad((d) => api.getMyTeams(d), [])
  const teams = useMemo(() => mine.data?.teams || [], [mine.data])
  const teamId = params.get('team') || teams[0]?.id || null
  const team = useTrainingLoad((d) => (teamId ? api.getTeam(d, teamId) : Promise.resolve(null)), [teamId])
  const tab = params.get('tab') || 'cohorts'
  const [learners, setLearners] = useState({ rows: [], loading: false, error: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [renaming, setRenaming] = useState(null)
  const [invite, setInvite] = useState({ email: '', name: '', cohortIds: [] })
  const [instructor, setInstructor] = useState({ email: '', name: '' })

  const set = (patch) => {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(patch)) { if (v == null) next.delete(k); else next.set(k, v) }
    setParams(next, { replace: true })
  }

  useEffect(() => {
    if (tab !== 'learners' || !teamId) return undefined
    let cancelled = false
    Promise.resolve().then(() => {
      if (cancelled) return
      setLearners((s) => ({ ...s, loading: true, error: '' }))
      api.getLearners(db, teamId)
        .then((r) => { if (!cancelled) setLearners({ rows: r.learners || [], loading: false, error: '' }) })
        .catch((e) => { if (!cancelled) setLearners({ rows: [], loading: false, error: e.message }) })
    })
    return () => { cancelled = true }
  }, [db, tab, teamId, team.data])

  const run = async (fn, success) => {
    setBusy(true)
    setError('')
    try {
      const res = await fn()
      team.reload()
      mine.reload()
      if (success) showSuccess(typeof success === 'function' ? success(res) : success)
      return res
    } catch (e) {
      setError(e.message)
      return null
    } finally {
      setBusy(false)
    }
  }

  if (mine.loading && !mine.data) return <div className={`p-8 ${muted}`}>Loading…</div>
  if (mine.moduleOff) return <div className="px-4 py-6 max-w-4xl mx-auto"><ModuleOff /></div>

  const data = team.data
  const t = data?.team
  const role = data?.role
  const owner = role === 'owner'
  const writable = !!t?.writable
  const paid = params.get('paid')

  const tabs = [
    { value: 'cohorts', label: 'Cohorts' },
    { value: 'learners', label: 'Learners' },
    { value: 'assignments', label: 'Assignments' },
    ...(owner ? [{ value: 'seats', label: 'Seats and instructors' }] : []),
    { value: 'confirm', label: `Certificates to confirm${data?.requests?.length ? ` (${data.requests.length})` : ''}` },
  ]

  const cohortOptions = (data?.cohorts || []).map((c) => ({ value: c.id, label: c.name }))
  const helpKeys = [`${schema}.team_subscriptions.team_name`, `${schema}.team_subscription_seats.invited_email`,
    `${schema}.team_subscription_seats.invited_name`, `${schema}.training_instructors.email`, `${schema}.training_instructors.display_name`]

  const decide = (request, approve, comment) => run(
    () => api.decideCertificate(db, request.id, approve, comment),
    { recordId: request.learner_name || 'Certificate request', operation: 'updated', message: approve ? 'The certificate is issued and the learner is told.' : 'The request is returned to the learner with your comment.' },
  )

  return (
    <div className="text-gray-900 dark:text-gray-100 px-4 py-6">
      <div className="max-w-5xl mx-auto space-y-4">
        <PageTitle title={t ? t.name : 'Training team'} subtitle={t ? `${owner ? 'You own this team' : 'You are an instructor'} · ${t.seats_used} of ${t.seat_limit} seats used` : 'Train a group of learners in the Simulator.'}>
          {teams.length > 1 && (
            <div className="w-64">
              <SelectField id="tb-team" aria-label="Team" forceNative options={teams.map((x) => ({ value: x.id, label: x.name }))} value={teamId || ''} onChange={(v) => set({ team: v, tab: null })} />
            </div>
          )}
          <Link to={api.myTrainingPath()} className={secondaryBtn}>My training</Link>
          <Link to={api.buyPath()} className={secondaryBtn}>Buy team seats</Link>
        </PageTitle>
        <ErrorLine message={error || mine.error || team.error} />

        {paid && (
          <div role="status" className="rounded-lg border border-green-200 dark:border-green-800 bg-green-50 dark:bg-green-900/30 p-3 text-sm text-green-800 dark:text-green-200 flex items-start justify-between gap-2">
            <span>Thank you. Your payment ({paid}) is being confirmed; the team updates as soon as Paynow tells us it is paid. Refresh in a minute if you do not see it yet.</span>
            <button type="button" className={smallBtn} onClick={() => { set({ paid: null }); team.reload(); mine.reload() }}>OK</button>
          </div>
        )}

        {!teams.length ? <NoTeam data={mine.data} /> : !t ? (
          team.loading ? <div className={`p-8 ${muted}`}>Loading…</div> : <p className={`text-sm ${muted}`}>This team could not be found.</p>
        ) : (
          <>
            <div className={`${panel} p-4 flex flex-wrap items-center gap-3 text-sm`}>
              <TeamChip status={t.status} />
              <span>{t.billing_cycle === 'yearly' ? 'Yearly' : 'Monthly'}</span>
              <span className={muted}>Paid until {dates.date(t.expires_at)}</span>
              {t.status === 'grace' && <span className={muted}>· read-only until {dates.date(t.grace_until)}</span>}
              {t.status === 'ended' && t.history_until && <span className={muted}>· history kept until {dates.date(t.history_until)}</span>}
              <span className={muted}>· Owner {t.owner_name || '—'}</span>
              {owner && (
                <span className="ml-auto flex flex-wrap gap-2">
                  {t.status !== 'ended' && <button type="button" className={smallBtn} onClick={() => navigate(api.buyPath('renew', t.id))}>Renew</button>}
                  {t.status === 'active' && <button type="button" className={smallBtn} onClick={() => navigate(api.buyPath('add_seats', t.id))}>Add seats</button>}
                  {writable && <button type="button" className={smallBtn} onClick={() => setRenaming(t.name)}>Rename</button>}
                </span>
              )}
            </div>

            {!writable && t.status !== 'ended' && (
              <p className="rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/30 p-3 text-sm text-amber-800 dark:text-amber-200">
                The paid period has ended, so the team is read-only. {owner ? 'Renew it to invite learners and set assignments again.' : 'Ask the team owner to renew it.'}
              </p>
            )}

            {renaming !== null && (
              <FieldHelpScope helpKeys={helpKeys} formKey="training-team-rename">
                <div className={`${panel} p-4 flex flex-wrap items-end gap-2`}>
                  <div className="flex-1 min-w-[14rem]">
                    <FieldLabelWithHelp helpKey={`${schema}.team_subscriptions.team_name`} htmlFor="tb-team-name" className="block text-sm font-medium mb-1" required>Team name</FieldLabelWithHelp>
                    <input id="tb-team-name" className={inputClass} maxLength={120} value={renaming} onChange={(e) => setRenaming(e.target.value)} />
                  </div>
                  <button type="button" className={primaryBtn} disabled={busy || !renaming.trim()} onClick={async () => {
                    const ok = await run(() => api.renameTeam(db, t.id, renaming.trim()), { recordId: renaming.trim(), operation: 'updated', message: 'The team name is saved.' })
                    if (ok) setRenaming(null)
                  }}>Save</button>
                  <button type="button" className={secondaryBtn} onClick={() => setRenaming(null)}>Cancel</button>
                </div>
              </FieldHelpScope>
            )}

            <TabBar tabs={tabs} value={tab} onChange={(v) => set({ tab: v })} label="Training team" />

            {tab === 'cohorts' && (
              <div className="space-y-3">
                {writable && <Link to={api.cohortCreatePath(t.id)} className={`${primaryBtn} w-fit`}>New cohort</Link>}
                <SimpleRecordList
                  pageId="sim-training-cohorts"
                  rows={data.cohorts || []}
                  loading={team.loading}
                  emptyText="No cohorts yet. A cohort is a named group of learners, for example one intake or class."
                  searchPlaceholder="Search cohorts…"
                  exportBaseName={`${t.name} cohorts`}
                  onRowClick={(r) => navigate(api.cohortPath(r.reference || r.id))}
                  columns={[
                    { key: 'name', label: 'Cohort', primary: true },
                    { key: 'reference', label: 'Reference' },
                    { key: 'start_date', label: 'Starts', render: (r) => dates.date(r.start_date) },
                    { key: 'end_date', label: 'Ends', render: (r) => dates.date(r.end_date) },
                    { key: 'members', label: 'Learners' },
                    { key: 'assignments', label: 'Assignments' },
                    { key: 'requires_confirmation', label: 'Instructor confirms certificates', render: (r) => (r.requires_confirmation ? 'Yes' : 'No') },
                  ]}
                />
              </div>
            )}

            {tab === 'learners' && (
              <div className="space-y-2">
                <ErrorLine message={learners.error} />
                <SimpleRecordList
                  pageId="sim-training-learners"
                  rows={learners.rows}
                  loading={learners.loading}
                  emptyText="No learners yet."
                  searchPlaceholder="Search learners…"
                  exportBaseName={`${t.name} learners`}
                  onRowClick={(r) => navigate(api.learnerPath(r.id))}
                  columns={[
                    { key: 'name', label: 'Learner', primary: true },
                    { key: 'email', label: 'Email' },
                    { key: 'status', label: 'Seat', render: (r) => <SeatChip status={r.status} />, sortValue: (r) => api.SEAT_STATUS[r.status] },
                    { key: 'cohorts', label: 'Cohorts', render: (r) => (r.cohorts || []).map((c) => c.name).join(', ') || '—', sortValue: (r) => (r.cohorts || []).map((c) => c.name).join(', ') },
                    { key: 'runs_completed', label: 'Runs finished' },
                    { key: 'best_score', label: 'Best score', render: (r) => api.scoreText(r.best_score) },
                    { key: 'certificates', label: 'Certificates' },
                    { key: 'last_activity', label: 'Last activity', render: (r) => dates.when(r.last_activity) },
                  ]}
                />
              </div>
            )}

            {tab === 'assignments' && (
              <div className="space-y-3">
                {writable && (data.cohorts || []).length > 0 && <Link to={`${api.TRAINING_BASE}/assignments/new`} className={`${primaryBtn} w-fit`}>New assignment</Link>}
                {writable && !(data.cohorts || []).length && <p className={`text-sm ${muted}`}>Make a cohort first; assignments are set for a cohort.</p>}
                <SimpleRecordList
                  pageId="sim-training-assignments"
                  rows={data.assignments || []}
                  loading={team.loading}
                  emptyText="No assignments yet."
                  searchPlaceholder="Search assignments…"
                  exportBaseName={`${t.name} assignments`}
                  onRowClick={(r) => navigate(api.assignmentPath(r.reference || r.id))}
                  columns={[
                    { key: 'title', label: 'Assignment', primary: true },
                    { key: 'reference', label: 'Reference' },
                    { key: 'cohort_name', label: 'Cohort' },
                    { key: 'kind', label: 'Type', render: (r) => api.KIND_LABELS[r.kind] || r.kind },
                    { key: 'item', label: 'Path or scenario', render: (r) => r.path_title || r.scenario_name || '—', sortValue: (r) => r.path_title || r.scenario_name },
                    { key: 'due_date', label: 'Due', render: (r) => dates.date(r.due_date) },
                  ]}
                />
              </div>
            )}

            {tab === 'seats' && owner && (
              <FieldHelpScope helpKeys={helpKeys} formKey="training-team-seats">
                <div className="space-y-4">
                  <Section title={`Seats (${t.seats_used} of ${t.seat_limit} used)`} actions={writable && <Link to={api.bulkInvitePath(t.id)} className={smallBtn}>Invite many</Link>}>
                    {writable && (
                      <div className="grid gap-3 sm:grid-cols-3 items-end">
                        <div>
                          <FieldLabelWithHelp helpKey={`${schema}.team_subscription_seats.invited_email`} htmlFor="tb-inv-email" className="block text-sm font-medium mb-1" required>Learner email</FieldLabelWithHelp>
                          <input id="tb-inv-email" type="email" maxLength={254} className={inputClass} value={invite.email} onChange={(e) => setInvite((f) => ({ ...f, email: e.target.value }))} />
                        </div>
                        <div>
                          <FieldLabelWithHelp helpKey={`${schema}.team_subscription_seats.invited_name`} htmlFor="tb-inv-name" className="block text-sm font-medium mb-1">Name</FieldLabelWithHelp>
                          <input id="tb-inv-name" maxLength={120} className={inputClass} value={invite.name} onChange={(e) => setInvite((f) => ({ ...f, name: e.target.value }))} />
                        </div>
                        <button type="button" className={primaryBtn} disabled={busy || !invite.email.trim()} onClick={async () => {
                          const email = invite.email.trim()
                          const ok = await run(() => api.inviteLearner(db, t.id, email, invite.name.trim(), invite.cohortIds),
                            { recordId: email, operation: 'created', message: 'The invitation is sent. The seat is used until you revoke it.' })
                          if (ok) setInvite({ email: '', name: '', cohortIds: [] })
                        }}>Invite learner</button>
                        {cohortOptions.length > 0 && (
                          <fieldset className="sm:col-span-3">
                            <legend className="text-sm font-medium mb-1">Add to cohorts</legend>
                            <div className="flex flex-wrap gap-3">
                              {cohortOptions.map((c) => (
                                <label data-help="exempt" key={c.value} className="inline-flex items-center gap-1.5 text-sm">
                                  <input type="checkbox" checked={invite.cohortIds.includes(c.value)} onChange={(e) => setInvite((f) => ({
                                    ...f, cohortIds: e.target.checked ? [...f.cohortIds, c.value] : f.cohortIds.filter((x) => x !== c.value),
                                  }))} />
                                  {c.label}
                                </label>
                              ))}
                            </div>
                          </fieldset>
                        )}
                      </div>
                    )}
                    <MiniTable
                      headers={['Learner', 'Email', 'Status', 'Invited', '']}
                      empty="No seats used yet."
                      rows={(data.seats || []).map((s) => [
                        s.name, s.email, <SeatChip key="s" status={s.status} />, dates.date(s.invited_at),
                        <span key="a" className="flex gap-1 justify-end">
                          {writable && s.status === 'invited' && <button type="button" className={smallBtn} disabled={busy} onClick={() => run(() => api.resendInvite(db, s.id), { recordId: s.email, operation: 'updated', message: 'The invitation is sent again.' })}>Resend</button>}
                          {s.status !== 'revoked' && (
                            <RowActionButton variant="delete" label={`Revoke seat of ${s.name}`} onClick={async () => {
                              const ok = await confirm({ title: `Revoke the seat of ${s.name}?`, message: 'They lose team access and the seat becomes free. Their results stay in the team history up to today.', confirmLabel: 'Revoke', danger: true })
                              if (ok) run(() => api.revokeSeat(db, s.id), { recordId: s.email, operation: 'updated', message: 'The seat is revoked and free again.' })
                            }} />
                          )}
                        </span>,
                      ])}
                    />
                  </Section>

                  <Section title="Instructors">
                    <p className={`text-sm ${muted}`}>Instructors see and manage the cohorts you give them. You are always an instructor of your own team.</p>
                    {writable && (
                      <div className="grid gap-3 sm:grid-cols-3 items-end">
                        <div>
                          <FieldLabelWithHelp helpKey={`${schema}.training_instructors.email`} htmlFor="tb-ins-email" className="block text-sm font-medium mb-1" required>Instructor email</FieldLabelWithHelp>
                          <input id="tb-ins-email" type="email" maxLength={254} className={inputClass} value={instructor.email} onChange={(e) => setInstructor((f) => ({ ...f, email: e.target.value }))} />
                        </div>
                        <div>
                          <FieldLabelWithHelp helpKey={`${schema}.training_instructors.display_name`} htmlFor="tb-ins-name" className="block text-sm font-medium mb-1">Name</FieldLabelWithHelp>
                          <input id="tb-ins-name" maxLength={120} className={inputClass} value={instructor.name} onChange={(e) => setInstructor((f) => ({ ...f, name: e.target.value }))} />
                        </div>
                        <button type="button" className={primaryBtn} disabled={busy || !instructor.email.trim()} onClick={async () => {
                          const email = instructor.email.trim()
                          const ok = await run(() => api.inviteInstructor(db, t.id, email, instructor.name.trim()),
                            { recordId: email, operation: 'created', message: 'The invitation is sent. They can accept it with any Simulator account.' })
                          if (ok) setInstructor({ email: '', name: '' })
                        }}>Invite instructor</button>
                      </div>
                    )}
                    <MiniTable
                      headers={['Instructor', 'Email', 'Status', 'Cohorts', '']}
                      empty="No instructors yet."
                      rows={(data.instructors || []).map((i) => [
                        i.name, i.email, i.status === 'active' ? 'Active' : 'Invited', (i.cohorts || []).join(', ') || '—',
                        <span key="a" className="flex justify-end">
                          <RowActionButton variant="delete" label={`Remove ${i.name}`} onClick={async () => {
                            const ok = await confirm({ title: `Remove ${i.name}?`, message: 'They stop seeing this team and its cohorts.', confirmLabel: 'Remove', danger: true })
                            if (ok) run(() => api.removeInstructor(db, i.id), { recordId: i.email, operation: 'deleted', message: 'The instructor is removed.' })
                          }} />
                        </span>,
                      ])}
                    />
                  </Section>

                  <Section title="Payments">
                    <MiniTable
                      headers={['Date', 'What', 'Seats', 'Period', 'Amount']}
                      numeric={[2, 4]}
                      empty="No payments yet."
                      rows={(data.payments || []).map((p) => [
                        dates.date(p.created_at), api.PAYMENT_ACTIONS[p.action] || p.action, String(p.seats ?? '—'),
                        `${dates.date(p.period_start)} – ${dates.date(p.period_end)}`, `${p.currency || ''} ${Number(p.amount || 0).toFixed(2)}`.trim(),
                      ])}
                    />
                  </Section>
                </div>
              </FieldHelpScope>
            )}

            {tab === 'confirm' && (
              <Section title="Certificates to confirm">
                <p className={`text-sm ${muted}`}>Learners in cohorts where an instructor confirms certificates wait here once the Simulator finds they qualify.</p>
                {(data.requests || []).length ? (
                  <ul className="space-y-2">
                    {data.requests.map((q) => <RequestRow key={q.id} request={q} dates={dates} busy={busy} onDecide={decide} />)}
                  </ul>
                ) : <p className={`text-sm ${muted}`}>Nothing is waiting.</p>}
              </Section>
            )}
          </>
        )}
      </div>
      {dialog}
      {modal}
    </div>
  )
}
