/**
 * v1373 — public certificate check (T8): anyone with the number (or the QR code) sees whether a Simulator certificate
 * is valid, who holds it and the competency levels on it. No sign-in. /verify/:number
 */
import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import * as api from '@nidus/shared/simTraining/trainingService.js'
import { Chip, inputClass, muted, panel, primaryBtn, useDates, useTrainingLoad } from './common.jsx'

export default function VerifyCertificatePage() {
  const { number = '' } = useParams()
  const navigate = useNavigate()
  const dates = useDates(null)
  const [typed, setTyped] = useState(number)
  const got = useTrainingLoad((d) => (number ? api.verifyCertificate(d, number) : Promise.resolve(null)), [number])
  const c = got.data?.certificate

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950 text-gray-900 dark:text-gray-100 px-4 py-10">
      <div className="max-w-xl mx-auto space-y-4">
        <h1 className="text-xl font-semibold">Check a Simulator certificate</h1>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (typed.trim()) navigate(api.verifyPath(typed.trim())) }}>
          <label data-help="exempt" htmlFor="vc-number" className="sr-only">Certificate number</label>
          <input id="vc-number" className={inputClass} maxLength={60} placeholder="Certificate number" value={typed} onChange={(e) => setTyped(e.target.value)} />
          <button type="submit" className={primaryBtn}>Check</button>
        </form>
        {number && got.loading && <p className={`text-sm ${muted}`}>Checking…</p>}
        {number && !got.loading && !c && (
          <div className={`${panel} p-4 text-sm`}>No certificate has the number <span className="font-mono">{number}</span>. Check it was typed correctly.</div>
        )}
        {c && (
          <div className={`${panel} p-4 space-y-3 text-sm`}>
            <div className="flex flex-wrap items-center gap-2">
              {c.status === 'revoked' ? <Chip tone="red">Revoked</Chip> : <Chip tone="green">Valid</Chip>}
              <span className="font-mono">{c.number}</span>
            </div>
            <div className="text-lg font-semibold">{c.title}</div>
            <div>Held by <strong>{c.learner_name || '—'}</strong>, issued {dates.date(c.issue_date)}.</div>
            {c.status === 'revoked' && <div className="text-red-700 dark:text-red-300">Revoked on {dates.date(c.revoked_at)}. It is no longer valid.</div>}
            {(c.competencies || []).length > 0 && (
              <ul className="list-disc pl-5">
                {c.competencies.map((x) => <li key={x.label}>{x.label}: {api.levelLabel(x.level)}</li>)}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
