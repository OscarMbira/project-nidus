/**
 * v1373 — one learner of a training team (T4, T6, T7): seat, competencies per role, practice runs with the AI
 * Assessor's ratings, learning paths, assignments and certificates. /simulator/practice-training-team/learners/:seatId
 * Seats have no display ID or other unique name, so the seat id is in the address (rule 16.3 allows it).
 * Results are shown from the day the learner joined until their seat was revoked (T4).
 */
import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { useSuccessModal } from '@nidus/shared/hooks/useSuccessModal'
import * as api from '@nidus/shared/simTraining/trainingService.js'
import SelectField from '../SelectField.jsx'
import ExportRecordMenu from '../ExportRecordMenu.jsx'
import {
  AssignmentChip, BackButton, Chip, CompetenceTable, ErrorLine, LevelChip, MiniTable, ModuleOff, PageTitle, Section, SeatChip,
  dangerBtn, inputClass, muted, secondaryBtn, smallBtn, useDates, useTrainingLoad,
} from './common.jsx'

function RevokeForm({ certificate, onRevoke, onCancel, busy }) {
  const [reason, setReason] = useState('')
  return (
    <div className="space-y-2 rounded-lg border border-red-200 dark:border-red-800 p-3">
      <label data-help="exempt" htmlFor={`rv-${certificate.id}`} className="block text-sm font-medium text-gray-800 dark:text-gray-200">Why is {certificate.name} ({certificate.number}) revoked? (required)</label>
      <textarea id={`rv-${certificate.id}`} rows={2} maxLength={1000} className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)} />
      <div className="flex gap-2">
        <button type="button" className={dangerBtn} disabled={busy || !reason.trim()} onClick={() => onRevoke(certificate, reason.trim())}>Revoke certificate</button>
        <button type="button" className={secondaryBtn} disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </div>
  )
}

export default function LearnerPage() {
  const { seatId } = useParams()
  const { db } = useAppConfig()
  const dates = useDates(null)
  const { showSuccess, modal } = useSuccessModal()
  const [role, setRole] = useState(null)
  const [revoking, setRevoking] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [openRun, setOpenRun] = useState(null)
  const got = useTrainingLoad((d) => api.getLearner(d, seatId, role), [seatId, role])

  if (got.loading && !got.data) return <div className={`p-8 ${muted}`}>Loading…</div>
  if (got.moduleOff) return <div className="px-4 py-6 max-w-3xl mx-auto"><BackButton /><ModuleOff /></div>
  const d = got.data
  if (!d) {
    return (
      <div className="px-4 py-6 max-w-3xl mx-auto">
        <BackButton />
        <ErrorLine message={got.error} />
        <p className={`text-sm ${muted}`}>This learner could not be found.</p>
      </div>
    )
  }

  const seat = d.seat || {}
  const { sections, record } = api.buildLearnerExport(d, { date: dates.date })
  const revoke = async (certificate, reason) => {
    setBusy(true)
    setError('')
    try {
      await api.revokeCertificate(db, certificate.id, reason)
      setRevoking(null)
      got.reload()
      showSuccess({ recordId: certificate.number, operation: 'updated', message: 'The certificate is revoked. Its public check page now shows it as revoked, and the learner is told.' })
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="text-gray-900 dark:text-gray-100 px-4 py-6">
      <div className="max-w-5xl mx-auto space-y-4">
        <BackButton label="Back" />
        <PageTitle title={seat.name || 'Learner'} subtitle={seat.email}>
          <ExportRecordMenu sections={sections} record={record} baseFilename={`Learner ${seat.name || ''}`.trim()} />
        </PageTitle>
        <ErrorLine message={error || got.error} />

        <Section title="Seat">
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <SeatChip status={seat.status} />
            <span className={muted}>Invited {dates.date(seat.invited_at)}</span>
            {seat.claimed_at && <span className={muted}>· joined {dates.date(seat.claimed_at)}</span>}
            {seat.revoked_at && <span className={muted}>· revoked {dates.date(seat.revoked_at)}</span>}
            <span className={muted}>· cohorts: {(seat.cohorts || []).map((c) => c.name).join(', ') || '—'}</span>
          </div>
          {d.window?.from
            ? <p className={`text-xs ${muted}`}>Results shown from {dates.date(d.window.from)} to {d.window.to ? dates.date(d.window.to) : 'now'}.</p>
            : <p className={`text-xs ${muted}`}>Results appear once the learner accepts the invitation.</p>}
        </Section>

        <Section
          title="Competencies"
          actions={(d.roles || []).length > 1 && (
            <div className="w-56">
              <SelectField id="ln-role" aria-label="Role" forceNative options={d.roles.map((r) => ({ value: r, label: api.roleLabel(r) }))} value={d.competence_role || ''} onChange={setRole} />
            </div>
          )}
        >
          <CompetenceTable competence={d.competence} />
        </Section>

        <Section title={`Practice runs (${(d.runs || []).length})`}>
          {(d.runs || []).length ? (
            <ul className="space-y-2">
              {d.runs.map((r) => (
                <li key={r.id} className="rounded-lg border border-gray-200 dark:border-gray-700 p-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{r.scenario}</span>
                    <span className={muted}>· {api.roleLabel(r.role)} · {dates.when(r.completed_at)} · score {api.scoreText(r.score)}</span>
                    {r.assessment && <button type="button" className={`${smallBtn} ml-auto`} onClick={() => setOpenRun(openRun === r.id ? null : r.id)}>{openRun === r.id ? 'Hide ratings' : 'AI Assessor ratings'}</button>}
                  </div>
                  {openRun === r.id && r.assessment && (
                    <div className="mt-2 space-y-2">
                      {r.assessment.summary && <p className="text-gray-700 dark:text-gray-300 whitespace-pre-wrap">{r.assessment.summary}</p>}
                      <MiniTable
                        headers={['Criterion', 'Level (1–4)', 'Why']}
                        rows={(r.assessment.criteria || []).map((c) => [c.title, String(c.level ?? '—'), c.reason || '—'])}
                      />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          ) : <p className={`text-sm ${muted}`}>No finished runs in this period.</p>}
        </Section>

        <Section title="Learning paths">
          <MiniTable
            headers={['Path', 'Role', 'Modules done']}
            numeric={[2]}
            empty="No learning path started."
            rows={(d.paths || []).map((p) => [p.title, api.roleLabel(p.role), `${p.done} of ${p.total}`])}
          />
        </Section>

        <Section title="Assignments">
          <MiniTable
            headers={['Assignment', 'Cohort', 'Due', 'Status']}
            empty="No assignments."
            rows={(d.assignments || []).map((a) => [a.title, a.cohort_name || '—', dates.date(a.due_date), <AssignmentChip key="s" status={a.status} />])}
          />
        </Section>

        <Section title="Certificates">
          {(d.certificates || []).length ? (
            <ul className="space-y-2">
              {d.certificates.map((c) => (
                <li key={c.id} className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-medium">{c.name}</span>
                    <span className={`font-mono ${muted}`}>{c.number}</span>
                    <span className={muted}>· {dates.date(c.issue_date)}</span>
                    {c.status === 'revoked' ? <Chip tone="red">Revoked</Chip> : <Chip tone="green">Valid</Chip>}
                    {c.can_revoke && revoking !== c.id && <button type="button" className={`${smallBtn} ml-auto`} onClick={() => setRevoking(c.id)}>Revoke</button>}
                  </div>
                  {c.status === 'revoked' && c.revoke_reason && <p className={`text-xs ${muted}`}>Reason: {c.revoke_reason}</p>}
                  {revoking === c.id && <RevokeForm certificate={c} busy={busy} onRevoke={revoke} onCancel={() => setRevoking(null)} />}
                </li>
              ))}
            </ul>
          ) : <p className={`text-sm ${muted}`}>No certificates in this period.</p>}
        </Section>
        <p className={`text-xs ${muted}`}>Levels: <LevelChip level="advanced" /> <LevelChip level="competent" /> <LevelChip level="developing" /> <LevelChip level="beginning" /></p>
      </div>
      {modal}
    </div>
  )
}
