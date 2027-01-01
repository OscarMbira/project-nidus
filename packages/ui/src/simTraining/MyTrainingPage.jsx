/**
 * v1373 — My training (learner, T4, T5, T7, T14): my teams (with the notice that instructors see my results),
 * assignments with due dates, competencies per role, certificate requests and my certificates.
 * /simulator/practice-training-team/my[?role=<role>]
 * Certificates stay mine after a team ends (T14).
 */
import { Link, useSearchParams } from 'react-router-dom'
import * as api from '@nidus/shared/simTraining/trainingService.js'
import SelectField from '../SelectField.jsx'
import {
  AssignmentChip, Chip, CompetenceTable, ErrorLine, MiniTable, ModuleOff, PageTitle, Section, muted, smallBtn, useDates,
  useTrainingLoad,
} from './common.jsx'

const certificatePath = (number) => `${api.TRAINING_BASE}/my/certificates/${encodeURIComponent(number)}`

export default function MyTrainingPage() {
  const dates = useDates(null)
  const [params, setParams] = useSearchParams()
  const role = params.get('role')
  const got = useTrainingLoad((d) => api.getMyTraining(d, role), [role])

  if (got.loading && !got.data) return <div className={`p-8 ${muted}`}>Loading…</div>
  if (got.moduleOff) return <div className="px-4 py-6 max-w-3xl mx-auto"><ModuleOff /></div>
  const d = got.data || {}
  const roleOptions = Object.entries(api.ROLE_LABELS).map(([value, label]) => ({ value, label }))

  return (
    <div className="text-gray-900 dark:text-gray-100 px-4 py-6">
      <div className="max-w-4xl mx-auto space-y-4">
        <PageTitle title="My training" subtitle="Your assignments, competencies and certificates." />
        <ErrorLine message={got.error} />

        {(d.teams || []).length > 0 && (
          <div className="rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-900/30 p-3 text-sm text-blue-900 dark:text-blue-100">
            You are on {d.teams.map((t) => `${t.team_name} (owner ${t.owner_name || '—'})`).join(', ')}. The team owner and your
            instructors can see your Simulator results, competencies and certificates from the day you joined while you hold the seat.
          </div>
        )}

        {d.on_team && (
          <Section title="Assignments">
            <MiniTable
              headers={['Assignment', 'Cohort', 'Due', 'Status', '']}
              empty="No assignments yet."
              rows={(d.assignments || []).map((a) => [
                <span key="t"><span className="font-medium">{a.title}</span><span className={`block text-xs ${muted}`}>{a.path_title || a.scenario_name}{a.instructions ? ` · ${a.instructions}` : ''}</span></span>,
                a.cohort_name || '—', dates.date(a.due_date), <AssignmentChip key="s" status={a.status} />,
                a.status !== 'done' && <Link key="go" to={a.kind === 'path' ? '/simulator/learning' : '/simulator/run/setup'} className={smallBtn}>{a.kind === 'path' ? 'Open learning' : 'Start a run'}</Link>,
              ])}
            />
          </Section>
        )}

        <Section
          title={`Competencies as ${api.roleLabel(d.competence_role)}`}
          actions={(
            <div className="w-56">
              <SelectField id="mt-role" aria-label="Role" forceNative options={roleOptions} value={d.competence_role || ''} onChange={(v) => setParams({ role: v }, { replace: true })} />
            </div>
          )}
        >
          <CompetenceTable competence={d.competence} />
        </Section>

        {(d.requests || []).length > 0 && (
          <Section title="Certificate requests">
            <ul className="space-y-2 text-sm">
              {d.requests.map((q) => (
                <li key={q.id} className="rounded-lg border border-gray-200 dark:border-gray-700 p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{q.certificate}</span>
                    {q.status === 'waiting' ? <Chip tone="amber">Waiting for an instructor</Chip> : <Chip tone="red">Returned</Chip>}
                    <span className={muted}>{dates.date(q.decided_at || q.created_at)}</span>
                  </div>
                  {q.comment && <p className="mt-1 text-gray-700 dark:text-gray-300">Instructor: {q.comment}</p>}
                  {q.status === 'returned' && <p className={`mt-1 text-xs ${muted}`}>Keep practising; you are checked again after your next finished run.</p>}
                </li>
              ))}
            </ul>
          </Section>
        )}

        <Section title="My certificates">
          <MiniTable
            headers={['Certificate', 'Number', 'Issued', 'Status', '']}
            empty="No certificates yet."
            rows={(d.certificates || []).map((c) => [
              c.name, <span key="n" className="font-mono">{c.number}</span>, dates.date(c.issue_date),
              c.status === 'revoked' ? <Chip key="s" tone="red">Revoked</Chip> : <Chip key="s" tone="green">Valid</Chip>,
              c.status !== 'revoked' && <Link key="v" to={certificatePath(c.number)} className={smallBtn}>View / PDF</Link>,
            ])}
          />
        </Section>
      </div>
    </div>
  )
}
