/**
 * v1371 — Sign-off tab (P4, P5, P11): the project manager sends a completed milestone with its published evidence
 * to the guests. In the Simulator the practice client decides at once and says why.
 */
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { sendForSignoff, withdrawSignoff } from '@nidus/shared/portalEvidence/portalService.js'
import SimpleRecordList from '../SimpleRecordList'
import { MilestoneStatus, SignoffBadge, muted, smallBtn } from './common.jsx'

export default function SignoffTab({ portal, state, dates, run, confirm }) {
  const { db, app } = useAppConfig()
  const sim = app === 'simulator'
  const party = state.wording?.party || 'Client'
  const latest = (milestoneId) => state.signoffs.find((s) => s.milestone_id === milestoneId && s.status !== 'withdrawn') || null
  const published = (milestoneId) => state.evidence.filter((e) => e.milestone_id === milestoneId && e.status === 'published').length
  const milestoneName = (id) => state.milestones.find((m) => m.id === id)?.name || '—'

  const send = async (m) => {
    const ok = await confirm({
      title: `Send ${m.name} for sign-off?`,
      message: sim
        ? `The practice ${party.toLowerCase()} decides at once, using the milestone status and its published evidence.`
        : `Every active guest is emailed and asked to accept or reject it. The ${published(m.id)} published evidence item(s) are kept with the request.`,
      confirmLabel: 'Send',
    })
    if (!ok) return
    await run(() => sendForSignoff(db, portal.id, m.id), (res) => ({
      recordId: res?.reference || m.name,
      operation: 'created',
      message: sim
        ? `${res?.decided_by || `The practice ${party.toLowerCase()}`} ${res?.status === 'accepted' ? 'accepted' : 'rejected'} the milestone: ${res?.comment || ''}`
        : 'The guests have been asked to sign off this milestone.',
    }))
  }

  const withdraw = async (s) => {
    const ok = await confirm({ title: `Withdraw the sign-off request for ${milestoneName(s.milestone_id)}?`, message: 'Guests can no longer decide on it.', confirmLabel: 'Withdraw', danger: true })
    if (!ok) return
    await run(() => withdrawSignoff(db, s.id), { recordId: s.reference || milestoneName(s.milestone_id), operation: 'updated', message: 'The sign-off request is withdrawn.' })
  }

  const milestoneColumns = [
    { key: 'name', label: 'Milestone', primary: true },
    { key: 'status', label: 'Status', render: (m) => <MilestoneStatus status={m.status} /> },
    { key: 'target_date', label: 'Target', render: (m) => dates.date(m.target_date), sortValue: (m) => m.target_date || '' },
    { key: 'evidence', label: 'Published evidence', render: (m) => published(m.id), sortValue: (m) => published(m.id) },
    { key: 'signoff', label: 'Sign-off', render: (m) => (latest(m.id) ? <SignoffBadge signoff={latest(m.id)} wording={state.wording} /> : '—'),sortValue: (m) => latest(m.id)?.status || '' },
    {
      key: 'actions',
      label: 'Actions',
      sortValue: () => '',
      render: (m) => {
        if (!state.can_manage) return null
        const s = latest(m.id)
        if (s?.status === 'waiting') return <button type="button" className={smallBtn} onClick={() => withdraw(s)}>Withdraw</button>
        if (s?.status === 'accepted') return null
        return (
          <button type="button" className={smallBtn} onClick={() => send(m)} disabled={!sim && m.status !== 'achieved'}
            title={!sim && m.status !== 'achieved' ? 'Only an Achieved milestone can be sent' : undefined}>
            Send for sign-off
          </button>
        )
      },
    },
  ]

  const historyColumns = [
    { key: 'reference', label: 'Reference', primary: true },
    { key: 'milestone', label: 'Milestone', render: (s) => milestoneName(s.milestone_id), sortValue: (s) => milestoneName(s.milestone_id) },
    { key: 'status', label: 'Status', render: (s) => <SignoffBadge signoff={s} wording={state.wording} /> },
    { key: 'sent_at', label: 'Sent', render: (s) => dates.when(s.sent_at), sortValue: (s) => s.sent_at || '' },
    { key: 'sent_by', label: 'Sent by' },
    { key: 'decided_name', label: 'Decided by' },
    { key: 'decided_at', label: 'Decided', render: (s) => (s.decided_at ? dates.when(s.decided_at) : '—'), sortValue: (s) => s.decided_at || '' },
    { key: 'comment', label: 'Comment' },
  ]

  return (
    <section className="space-y-6" aria-label="Sign-off">
      <div className="space-y-3">
        <p className={`text-sm ${muted}`}>
          {sim
            ? `Send a milestone to the practice ${party.toLowerCase()}. It accepts an Achieved milestone with published evidence and rejects anything else, with a reason. A rejected milestone is reopened.`
            : `Send an Achieved milestone with published evidence to the ${party.toLowerCase()}. They accept or reject it with a comment. A rejected milestone is reopened and you are told.`}
        </p>
        <SimpleRecordList
          pageId={`${app}-portal-signoff-milestones`}
          columns={milestoneColumns}
          rows={state.milestones}
          emptyText="This project has no milestones yet."
          searchPlaceholder="Search milestones…"
          exportBaseName={`Milestone sign-off ${portal.portal_name}`}
        />
      </div>
      <div className="space-y-2">
        <h2 className="text-sm font-semibold text-gray-900 dark:text-gray-100">Sign-off history</h2>
        <SimpleRecordList
          pageId={`${app}-portal-signoff-history`}
          columns={historyColumns}
          rows={state.signoffs}
          emptyText="No sign-off requests yet."
          searchPlaceholder="Search sign-offs…"
          exportBaseName={`Sign-off history ${portal.portal_name}`}
        />
      </div>
    </section>
  )
}
