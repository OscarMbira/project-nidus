/**
 * v1373 — accept an invitation to instruct a training team (T2: any signed-in Simulator account).
 * /simulator/practice-training-team/instructor?token=<invite token>
 */
import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { useSuccessModal } from '@nidus/shared/hooks/useSuccessModal'
import * as api from '@nidus/shared/simTraining/trainingService.js'
import { BackButton, ErrorLine, ModuleOff, PageTitle, muted, panel, primaryBtn, useTrainingLoad } from './common.jsx'

export default function InstructorAcceptPage() {
  const { db } = useAppConfig()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const token = params.get('token') || ''
  const { showSuccess, modal } = useSuccessModal()
  const info = useTrainingLoad((d) => (token ? api.getInstructorInvite(d, token) : Promise.reject(new Error(api.REASON_TEXT.invite_invalid))), [token])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const accept = async () => {
    setBusy(true)
    setError('')
    try {
      const res = await api.acceptInstructor(db, token)
      showSuccess({ recordId: info.data?.team_name || 'Training team', operation: 'updated', message: 'You are now an instructor on this team.', onOk: () => navigate(`${api.TRAINING_BASE}?team=${encodeURIComponent(res.team_id)}`, { replace: true }) })
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  if (info.loading) return <div className={`p-8 ${muted}`}>Loading…</div>
  if (info.moduleOff) return <div className="px-4 py-6 max-w-2xl mx-auto"><ModuleOff /></div>
  const d = info.data

  return (
    <div className="text-gray-900 dark:text-gray-100 px-4 py-6">
      <div className="max-w-2xl mx-auto space-y-4">
        <BackButton />
        <PageTitle title="Instructor invitation" />
        <ErrorLine message={error || info.error} />
        {d && (
          <div className={`${panel} p-4 space-y-3 text-sm`}>
            <p>
              {d.owner_name || 'The team owner'} invited {d.email} to instruct <strong>{d.team_name}</strong>. Instructors see the
              learners and results of the cohorts they are given, set assignments and confirm certificates.
            </p>
            <p className={muted}>You can accept with the account you are signed in with now.</p>
            {d.status === 'active' && !d.already_mine
              ? <p className="text-amber-700 dark:text-amber-300">This invitation has already been accepted.</p>
              : <button type="button" className={primaryBtn} disabled={busy} onClick={accept}>{d.already_mine ? 'Open the team' : 'Accept invitation'}</button>}
          </div>
        )}
      </div>
      {modal}
    </div>
  )
}
