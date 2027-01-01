/**
 * v1373 — my certificate as a printable page (T8): Print / Save as PDF uses the browser, with a QR code that opens
 * the public check page. /simulator/practice-training-team/my/certificates/:number (the certificate number is its ID).
 * Rendered without the app layout so the printout is the certificate only.
 */
import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import * as api from '@nidus/shared/simTraining/trainingService.js'
import { BackButton, ErrorLine, ModuleOff, muted, primaryBtn, useDates, useTrainingLoad } from './common.jsx'

export default function CertificatePage() {
  const { number } = useParams()
  const dates = useDates(null)
  const got = useTrainingLoad((d) => api.getMyCertificate(d, number), [number])
  const [qr, setQr] = useState('')

  useEffect(() => {
    let cancelled = false
    api.certificateQrDataUrl(number).then((url) => { if (!cancelled) setQr(url) }).catch(() => {})
    return () => { cancelled = true }
  }, [number])

  if (got.loading) return <div className={`p-8 ${muted}`}>Loading…</div>
  if (got.moduleOff) return <div className="px-4 py-6 max-w-3xl mx-auto"><ModuleOff /></div>
  const c = got.data?.certificate
  if (!c) {
    return (
      <div className="px-4 py-6 max-w-3xl mx-auto">
        <BackButton />
        <ErrorLine message={got.error} />
      </div>
    )
  }
  const levels = (Array.isArray(c.competency_levels) ? c.competency_levels : []).filter((l) => l.level && l.level !== 'not_rated')

  return (
    <div className="min-h-screen bg-gray-100 dark:bg-gray-950 print:bg-white px-4 py-6 print:p-0">
      <div className="max-w-3xl mx-auto space-y-4">
        <div className="flex items-center justify-between gap-2 print:hidden">
          <BackButton label="Back to My training" />
          <button type="button" className={primaryBtn} onClick={() => window.print()}>Print / Save as PDF</button>
        </div>
        {c.status === 'revoked' && <ErrorLine message="This certificate has been revoked." />}
        <article className="bg-white text-gray-900 rounded-xl border-4 border-double border-gray-300 p-10 text-center space-y-4 print:border-gray-400">
          <p className="uppercase tracking-widest text-xs text-gray-500">Project Management Simulator</p>
          <h1 className="text-3xl font-serif font-semibold">{c.name}</h1>
          <p className="text-sm text-gray-600">This certifies that</p>
          <p className="text-2xl font-semibold">{c.learner_name || '—'}</p>
          <p className="text-sm text-gray-600">
            met the standard in practice projects in the Simulator{c.team_name ? ` as a learner of ${c.team_name}` : ''}
            {c.score != null ? `, with a best score of ${api.scoreText(c.score)}` : ''}.
          </p>
          {levels.length > 0 && (
            <table className="mx-auto text-sm text-left">
              <thead><tr><th scope="col" className="pr-6 py-1 font-medium text-gray-600">Competency</th><th scope="col" className="py-1 font-medium text-gray-600">Level</th></tr></thead>
              <tbody>{levels.map((l) => <tr key={l.key || l.label}><td className="pr-6 py-0.5">{l.label}</td><td className="py-0.5">{api.levelLabel(l.level)}</td></tr>)}</tbody>
            </table>
          )}
          <div className="flex items-end justify-between pt-6 text-left text-xs text-gray-600">
            <div>
              <div>Issued {dates.date(c.issue_date)}</div>
              <div className="font-mono">No. {c.number}</div>
              <div>Check it at {api.verifyUrl(c.number)}</div>
            </div>
            {qr && <img src={qr} alt={`QR code to check certificate ${c.number}`} className="h-24 w-24" />}
          </div>
        </article>
      </div>
    </div>
  )
}
