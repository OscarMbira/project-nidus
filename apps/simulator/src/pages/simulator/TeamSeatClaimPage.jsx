import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { claimTeamSeat } from '../../services/sim/simTeamSeatService'

/**
 * Claim a training team seat from an invitation link (/simulator/team/claim?token=…).
 * v1373 (T4): before joining, the learner is told that the team owner and instructors see their Simulator results,
 * competencies and certificates from the day they join while they hold the seat.
 */
export default function TeamSeatClaimPage() {
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const token = searchParams.get('token')
  const [status, setStatus] = useState(token ? 'ready' : 'error') // 'ready' | 'claiming' | 'success' | 'error'
  const [err, setErr] = useState(token ? null : 'This invitation link is missing its token.')

  const claim = async () => {
    setStatus('claiming')
    const res = await claimTeamSeat(token)
    if (!res.success) {
      setStatus('error')
      setErr(res.error || 'Could not claim this seat')
      return
    }
    setStatus('success')
  }

  return (
    <div className="max-w-md mx-auto px-4 py-16 text-center text-gray-900 dark:text-gray-100">
      {status === 'ready' && (
        <>
          <h1 className="text-2xl font-bold mb-2">Join the training team</h1>
          <p className="text-sm text-gray-700 dark:text-gray-300 mb-6">
            When you join, the team owner and your instructors can see your Simulator results, competencies and
            certificates from today, for as long as you hold the seat. Your certificates stay yours if you leave.
          </p>
          <button type="button" onClick={claim} className="rounded bg-blue-600 text-white px-4 py-2 text-sm font-medium">
            Join the team
          </button>
        </>
      )}
      {status === 'claiming' && (
        <>
          <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-blue-600 mx-auto mb-4" />
          <p className="text-sm text-gray-600 dark:text-gray-400">Claiming your seat...</p>
        </>
      )}
      {status === 'success' && (
        <>
          <h1 className="text-2xl font-bold mb-2">Seat claimed</h1>
          <p className="text-sm text-gray-600 dark:text-gray-400 mb-6">
            You now have full access to Portfolio, Programme, and Project Manager practice scenarios. Your assignments are
            on My training.
          </p>
          <div className="flex justify-center gap-2">
            <button
              type="button"
              onClick={() => navigate('/simulator/practice-training-team/my')}
              className="rounded bg-blue-600 text-white px-4 py-2 text-sm font-medium"
            >
              My training
            </button>
            <button
              type="button"
              onClick={() => navigate('/simulator/run/setup')}
              className="rounded border border-gray-300 dark:border-gray-600 px-4 py-2 text-sm font-medium text-gray-800 dark:text-gray-200"
            >
              Start a scenario
            </button>
          </div>
        </>
      )}
      {status === 'error' && (
        <>
          <h1 className="text-2xl font-bold mb-2">Couldn't claim this seat</h1>
          <p className="text-sm text-red-600 dark:text-red-400">{err}</p>
        </>
      )}
    </div>
  )
}
