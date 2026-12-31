/**
 * v1371 — the page a client or donor sees (P2, P3, P4, P7, P12, P14). Platform: /portal/:slug (no Nidus account, no
 * menus): the personal link from the invitation (?t=) plus a 6-digit code emailed on each visit. Organisation branding,
 * "powered by Nidus", phone-friendly, light and dark.
 * Simulator "View as client" (P11): preview — the same page for a practice portal, read-only, from sim.portal_preview.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ExternalLink, LogOut, Mail } from 'lucide-react'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import { formatRegionalCurrency } from '@nidus/shared/utils/formatRegionalSettings'
import * as guest from '@nidus/shared/portalEvidence/guestPortalService.js'
import { getPreview, groupByMilestone, reasonText, resolvePortal } from '@nidus/shared/portalEvidence/portalService.js'
import FieldLabelWithHelp from '../FieldLabelWithHelp.jsx'
import ExportRecordMenu from '../ExportRecordMenu.jsx'
import DonorReportView from '../donorReporting/DonorReportView.jsx'
import { useConfirmDialog } from '../ConfirmDialog.jsx'
import {
  BackButton, Chip, ErrorLine, MilestoneStatus, SignoffBadge, datesFor, fileSize, inputClass, muted, panel, primaryBtn, secondaryBtn,
  smallBtn,
} from './common.jsx'

const RAG = { green: ['green', 'On track'], amber: ['amber', 'Some concerns'], red: ['red', 'At risk'] }

function Shell({ branding, title, children, footer = true }) {
  const logo = branding?.logo_url
  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950 text-gray-900 dark:text-gray-100">
      <header className="bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-800">
        <div className="max-w-4xl mx-auto px-4 py-3 flex items-center gap-3">
          {logo && <img src={logo} alt="" className="h-9 w-auto max-w-[140px] object-contain" />}
          <div className="min-w-0">
            <p className="font-semibold truncate">{branding?.organisation_name || 'Project portal'}</p>
            {title && <p className={`text-sm ${muted} truncate`}>{title}</p>}
          </div>
        </div>
      </header>
      <main className="max-w-4xl mx-auto px-4 py-6 space-y-4">{children}</main>
      {footer && <footer className={`text-center text-xs ${muted} pb-8`}>Powered by Nidus</footer>}
    </div>
  )
}

/** Brand colour on the main buttons when the organisation set one (P12). */
function brandStyle(branding) {
  const color = branding?.button_color || branding?.primary_color
  return color && /^#[0-9a-f]{3,8}$/i.test(color) ? { backgroundColor: color, borderColor: color } : undefined
}

function SignIn({ db, slug, token }) {
  const [info, setInfo] = useState(null)
  const [sent, setSent] = useState(null)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [onVerified, setOnVerified] = useState(false)

  useEffect(() => {
    let cancelled = false
    if (!token) { Promise.resolve().then(() => { if (!cancelled) setInfo({ ok: false, reason: 'no_link' }) }); return () => { cancelled = true } }
    guest.getBranding(db, slug, token)
      .then((res) => { if (!cancelled) setInfo(res) })
      .catch((e) => { if (!cancelled) setInfo({ ok: false, reason: 'offline', message: e.message }) })
    return () => { cancelled = true }
  }, [db, slug, token])

  const start = async () => {
    setBusy(true)
    setError('')
    try {
      const res = await guest.startSignIn(db, slug, token)
      if (!res?.ok) { setError(reasonText(res?.reason)); return }
      setSent(res)
      setCode('')
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const verify = async () => {
    setError('')
    const clean = guest.cleanCode(code)
    if (clean.length !== 6) { setError('Enter the 6-digit code from the email.'); return }
    setBusy(true)
    try {
      const res = await guest.verifyCode(db, slug, token, clean)
      if (!res?.ok) {
        setError(res?.reason === 'code_wrong' && res.tries_left != null
          ? `${reasonText(res.reason)} ${res.tries_left} ${res.tries_left === 1 ? 'try' : 'tries'} left.`
          : reasonText(res?.reason))
        if (res?.reason === 'too_many_tries' || res?.reason === 'code_expired') setSent(null)
        return
      }
      guest.rememberVisit(slug, res.visit_token)
      setOnVerified(true)
      window.dispatchEvent(new CustomEvent('nidus:portal-visit', { detail: slug }))
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  if (!info) return <Shell><p className={muted}>Loading…</p></Shell>
  if (!info.ok) {
    if (info.reason === 'link_invalid') guest.forgetLink(slug)
    return (
      <Shell>
        <section className={`${panel} p-6 space-y-2`}>
          <h1 className="text-lg font-semibold">This portal needs your personal link</h1>
          <p className="text-sm">
            {info.reason === 'offline'
              ? info.message
              : info.reason === 'link_invalid'
                ? 'This link no longer works. It may have ended or been replaced. Ask the project manager to send you a new invitation.'
                : 'Open the portal from the link in your invitation email. You only need to do this once on this device.'}
          </p>
        </section>
      </Shell>
    )
  }
  const brand = brandStyle(info.branding)
  return (
    <Shell branding={info.branding} title={info.portal?.name}>
      <section className={`${panel} p-6 space-y-4 max-w-md mx-auto`} aria-label="Sign in">
        <h1 className="text-lg font-semibold">Sign in to {info.portal?.name}</h1>
        {!sent ? (
          <>
            <p className="text-sm">For your security we email a 6-digit code to <strong>{info.email_hint}</strong> each time you visit.</p>
            <button type="button" className={`${primaryBtn} w-full justify-center`} style={brand} disabled={busy} onClick={start}>
              <Mail className="h-4 w-4" aria-hidden="true" /> {busy ? 'Sending…' : 'Email me a code'}
            </button>
          </>
        ) : (
          <FieldHelpScope helpKeys={['public.portal_guest_codes.code']} formKey="portal-guest-code">
            <p className="text-sm">
              {sent.sent ? `We sent a code to ${sent.email_hint}. It works for ${sent.minutes} minutes.` : `A code was sent to ${sent.email_hint} less than a minute ago. Check your email.`}
            </p>
            <div>
              <FieldLabelWithHelp helpKey="public.portal_guest_codes.code" htmlFor="pe-code" className="block text-sm font-medium mb-1" required>Code</FieldLabelWithHelp>
              <input id="pe-code" className={`${inputClass} text-lg tracking-widest`} inputMode="numeric" autoComplete="one-time-code" maxLength={7}
                value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') verify() }} />
            </div>
            <button type="button" className={`${primaryBtn} w-full justify-center mt-3`} style={brand} disabled={busy || onVerified} onClick={verify}>
              {busy ? 'Checking…' : 'Sign in'}
            </button>
            <button type="button" className={`${secondaryBtn} w-full justify-center mt-2`} disabled={busy} onClick={start}>Send a new code</button>
          </FieldHelpScope>
        )}
        <ErrorLine message={error} />
      </section>
    </Shell>
  )
}

function FileButton({ file, onOpen, disabled }) {
  return (
    <li className="flex items-center justify-between gap-3 py-1.5 text-sm">
      <span className="min-w-0 truncate">{file.name}{file.size ? <span className={`text-xs ${muted}`}> · {fileSize(file.size)}</span> : null}</span>
      <button type="button" className={smallBtn} disabled={disabled} onClick={() => onOpen(file)}>
        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" /> Open
      </button>
    </li>
  )
}

function SignoffCard({ milestone, wording, dates, onDecide, onOpenFile, preview }) {
  const [comment, setComment] = useState('')
  const s = milestone.signoff
  const party = (wording?.party || 'Client').toLowerCase()
  return (
    <div className="mt-3 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20 p-3 space-y-3">
      <p className="text-sm font-medium">Your sign-off is requested{s.sent_at ? ` (sent ${dates.date(s.sent_at)})` : ''}.</p>
      {(s.evidence || []).map((e) => (
        <div key={e.id} className="text-sm">
          <p className="font-medium">{e.title}{e.reference ? <span className={`text-xs ${muted}`}> · {e.reference}</span> : null}</p>
          {e.note && <p className="whitespace-pre-line">{e.note}</p>}
          <ul>{(e.files || []).map((f) => <FileButton key={f.id} file={f} onOpen={onOpenFile} disabled={preview} />)}</ul>
        </div>
      ))}
      {preview ? (
        <p className={`text-sm ${muted}`}>In the Simulator the practice {party} decides when you send the milestone.</p>
      ) : (
        <FieldHelpScope helpKeys={['public.portal_signoffs.comment']} formKey={`portal-decide-${s.id}`}>
          <FieldLabelWithHelp helpKey="public.portal_signoffs.comment" htmlFor={`pe-comment-${s.id}`} className="block text-sm font-medium mb-1" required>Comment</FieldLabelWithHelp>
          <textarea id={`pe-comment-${s.id}`} rows={3} maxLength={2000} className={inputClass} value={comment} onChange={(e) => setComment(e.target.value)} />
          <div className="flex flex-wrap gap-2 mt-2">
            <button type="button" className={primaryBtn} disabled={!comment.trim()} onClick={() => onDecide(milestone, 'accept', comment.trim())}>Accept</button>
            <button type="button" className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-red-600 text-white text-sm font-medium hover:bg-red-700 disabled:opacity-50" disabled={!comment.trim()} onClick={() => onDecide(milestone, 'reject', comment.trim())}>Reject</button>
          </div>
        </FieldHelpScope>
      )}
    </div>
  )
}

function highlightRows(snapshot) {
  const labels = {
    report_date: 'Report date', period_start: 'Period start', period_end: 'Period end', executive_summary: 'Summary',
    overall_status: 'Overall status', progress: 'Progress', completed_this_period: 'Completed this period',
    planned_next_period: 'Planned next period', schedule: 'Schedule', budget: 'Budget', quality: 'Quality', risks: 'Risks',
    issues: 'Issues', decisions_required: 'Decisions required', recommendations: 'Recommendations', status: 'Status',
  }
  return Object.entries(labels).filter(([k]) => snapshot?.[k]).map(([k, label]) => ({ key: k, label, value: String(snapshot[k]) }))
}

export function PortalView({ view, preview = false, onDecide, onOpenFile, onOpenReport, onSignOut }) {
  const sections = view.sections || []
  // A guest who comes from a sign-off email lands on the milestone waiting for them.
  const waiting = sections.some((s) => s.key === 'milestones') && (view.milestones || []).some((m) => m.signoff?.status === 'waiting')
  const [active, setActive] = useState(waiting ? 'milestones' : (sections[0]?.key || ''))
  const [openReport, setOpenReport] = useState(null)
  const dates = useMemo(() => datesFor(view.regional), [view.regional])
  const wording = view.wording || {}
  const brand = brandStyle(view.branding)
  const money = (n, currency) => (n == null ? '—' : formatRegionalCurrency(n, { ...(view.regional || {}), currency_code: currency || view.regional?.currency_code }))

  const evidenceGroups = groupByMilestone(view.evidence || [], view.milestones || [])
  const status = view.overview?.status
  const sectionBody = {
    overview: view.overview && (
      <div className="space-y-3">
        <div className={`${panel} p-4 space-y-1`}>
          <p className={`text-xs uppercase ${muted}`}>Status</p>
          {status ? (
            <>
              <Chip tone={RAG[status.rag]?.[0]}>{RAG[status.rag]?.[1] || status.rag}</Chip>
              {status.note && <p className="text-sm whitespace-pre-line">{status.note}</p>}
              <p className={`text-xs ${muted}`}>Updated {dates.when(status.at)}</p>
            </>
          ) : <p className="text-sm">No status update yet.</p>}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className={`${panel} p-4`}><p className={`text-xs uppercase ${muted}`}>{wording.milestones || 'Milestones'} achieved</p><p className="text-2xl font-semibold">{view.overview.milestones_achieved} / {view.overview.milestones_total}</p></div>
          <div className={`${panel} p-4`}><p className={`text-xs uppercase ${muted}`}>Planned finish</p><p className="text-lg font-semibold">{dates.date(view.project?.planned_end)}</p></div>
        </div>
      </div>
    ),
    milestones: (
      <ul className="space-y-3">
        {(view.milestones || []).length === 0 && <li className={`text-sm ${muted}`}>No milestones yet.</li>}
        {(view.milestones || []).map((m) => (
          <li key={m.id} className={`${panel} p-4`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-medium">{m.name}</p>
              <div className="flex gap-2"><MilestoneStatus status={m.status} />{m.signoff && <SignoffBadge signoff={m.signoff} wording={wording} />}</div>
            </div>
            <p className={`text-xs ${muted}`}>
              Target {dates.date(m.target_date)}{m.forecast_date ? ` · forecast ${dates.date(m.forecast_date)}` : ''}{m.actual_date ? ` · achieved ${dates.date(m.actual_date)}` : ''}
            </p>
            {m.signoff && m.signoff.status !== 'waiting' && m.signoff.comment && (
              <p className="text-sm mt-2"><span className={muted}>{m.signoff.decided_name} · {dates.date(m.signoff.decided_at)}:</span> {m.signoff.comment}</p>
            )}
            {m.signoff?.status === 'waiting' && (
              <SignoffCard milestone={m} wording={wording} dates={dates} onDecide={onDecide} onOpenFile={(f) => onOpenFile('evidence', f)} preview={preview} />
            )}
          </li>
        ))}
      </ul>
    ),
    evidence: (
      <div className="space-y-4">
        {evidenceGroups.length === 0 && <p className={`text-sm ${muted}`}>No evidence shared yet.</p>}
        {evidenceGroups.map((g) => (
          <div key={g.milestone?.id || 'none'} className="space-y-2">
            <h3 className="text-sm font-semibold">{g.milestone?.name || 'Other evidence'}</h3>
            {g.items.map((e) => (
              <div key={e.id} className={`${panel} p-4`}>
                <p className="font-medium">{e.title}</p>
                <p className={`text-xs ${muted}`}>{e.reference ? `${e.reference} · ` : ''}Shared {dates.date(e.published_at)}</p>
                {e.note && <p className="text-sm whitespace-pre-line mt-1">{e.note}</p>}
                <ul className="mt-2 divide-y divide-gray-100 dark:divide-gray-800">
                  {(e.files || []).map((f) => <FileButton key={f.id} file={f} onOpen={(x) => onOpenFile('evidence', x)} disabled={preview} />)}
                </ul>
              </div>
            ))}
          </div>
        ))}
      </div>
    ),
    invoices: (
      <div className="overflow-x-auto">
        {(view.invoices || []).length === 0 ? <p className={`text-sm ${muted}`}>No invoices issued yet.</p> : (
          <table className="min-w-full text-sm">
            <thead className="bg-gray-100 dark:bg-gray-800">
              <tr>{['Reference', 'Date', 'Due', 'Amount', 'Paid', 'Outstanding', 'Status'].map((h) => <th key={h} className="px-3 py-2 text-left font-medium">{h}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-800 bg-white dark:bg-gray-900">
              {view.invoices.map((i) => (
                <tr key={i.reference}>
                  <td className="px-3 py-2 font-mono">{i.reference}</td>
                  <td className="px-3 py-2">{dates.date(i.invoice_date)}</td>
                  <td className="px-3 py-2">{dates.date(i.due_date)}</td>
                  <td className="px-3 py-2">{money(i.amount, i.currency)}</td>
                  <td className="px-3 py-2">{money(i.paid, i.currency)}</td>
                  <td className="px-3 py-2">{money(i.outstanding, i.currency)}</td>
                  <td className="px-3 py-2">{i.status === 'part_paid' ? 'Part paid' : i.status.charAt(0).toUpperCase() + i.status.slice(1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    ),
    risks_issues: (
      <ul className="space-y-3">
        {(view.risks_issues || []).length === 0 && <li className={`text-sm ${muted}`}>Nothing shared yet.</li>}
        {(view.risks_issues || []).map((r) => (
          <li key={`${r.type}${r.reference}${r.title}`} className={`${panel} p-4`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-medium">{r.title}</p>
              <Chip tone={r.type === 'risk' ? 'amber' : 'red'}>{r.type === 'risk' ? 'Risk' : 'Issue'}</Chip>
            </div>
            <p className={`text-xs ${muted}`}>{r.reference ? `${r.reference} · ` : ''}Status: {r.status || '—'}</p>
            <p className="text-sm mt-1 whitespace-pre-line">{r.summary}</p>
          </li>
        ))}
      </ul>
    ),
    reports: (
      <ul className="space-y-3">
        {(view.reports || []).length === 0 && <li className={`text-sm ${muted}`}>No reports yet.</li>}
        {(view.reports || []).map((r) => {
          const rows = r.kind === 'highlight' ? highlightRows(r.snapshot) : []
          return (
            <li key={r.id} className={`${panel} p-4 space-y-2`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-medium">{r.title}</p>
                  <p className={`text-xs ${muted}`}>Published {dates.date(r.published_at)}</p>
                </div>
                {r.kind === 'file'
                  ? <button type="button" className={smallBtn} disabled={preview} onClick={() => onOpenFile('report', r)}><ExternalLink className="h-3.5 w-3.5" aria-hidden="true" /> Open PDF</button>
                  : <button type="button" className={smallBtn} onClick={() => { setOpenReport(openReport === r.id ? null : r.id); if (openReport !== r.id) onOpenReport?.(r) }}>{openReport === r.id ? 'Hide' : 'Read'}</button>}
              </div>
              {openReport === r.id && r.kind === 'donor' && <DonorReportView model={r.snapshot} date={dates.date} title={r.title} />}
              {openReport === r.id && r.kind !== 'donor' && (
                <div className="space-y-2">
                  <dl className="space-y-2 text-sm">
                    {rows.map((row) => (
                      <div key={row.key}>
                        <dt className={`text-xs uppercase ${muted}`}>{row.label}</dt>
                        <dd className="whitespace-pre-line">{row.key.endsWith('date') || row.key.startsWith('period') ? dates.date(row.value) : row.value}</dd>
                      </div>
                    ))}
                  </dl>
                  <ExportRecordMenu
                    sections={[{ title: r.title, fields: rows.map((row) => ({ key: row.key, label: row.label, fact: row.value.length < 80 })) }]}
                    record={Object.fromEntries(rows.map((row) => [row.key, row.key.endsWith('date') || row.key.startsWith('period') ? dates.date(row.value) : row.value]))}
                    baseFilename={r.title}
                  />
                </div>
              )}
            </li>
          )
        })}
      </ul>
    ),
  }

  return (
    <Shell branding={view.branding} title={`${view.portal?.name || ''}${view.project?.name ? ` · ${view.project.name}` : ''}`}>
      {preview && (
        <p role="status" className="rounded-lg border border-blue-300 dark:border-blue-700 bg-blue-50 dark:bg-blue-900/30 px-3 py-2 text-sm text-blue-900 dark:text-blue-100">
          Preview: this is what the {(wording.party || 'client').toLowerCase()} sees. Files and decisions work only in a live portal.
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">{wording.welcome || 'Welcome'}{view.guest?.name ? `, ${view.guest.name}` : ''}</h1>
        {!preview && onSignOut && <button type="button" className={secondaryBtn} onClick={onSignOut}><LogOut className="h-4 w-4" aria-hidden="true" /> Sign out</button>}
      </div>
      {view.manager?.name && (
        <p className="text-sm">
          Your project manager: <strong>{view.manager.name}</strong>
          {view.manager.email && <> · <a className="text-blue-700 dark:text-blue-300 underline" href={`mailto:${view.manager.email}`}>{view.manager.email}</a></>}
        </p>
      )}
      {sections.length === 0 ? <p className={`text-sm ${muted}`}>Nothing is shared in this portal yet.</p> : (
        <>
          <nav className="flex gap-2 overflow-x-auto pb-1" aria-label="Portal sections">
            {sections.map((s) => (
              <button key={s.key} type="button" aria-current={active === s.key ? 'page' : undefined}
                className={`shrink-0 rounded-full px-3 py-1.5 text-sm border ${active === s.key ? 'bg-blue-600 text-white border-blue-600' : 'bg-white dark:bg-gray-900 border-gray-300 dark:border-gray-700'}`}
                style={active === s.key ? brand : undefined} onClick={() => setActive(s.key)}>
                {s.label}
              </button>
            ))}
          </nav>
          <section aria-label={sections.find((s) => s.key === active)?.label}>{sectionBody[active] || null}</section>
        </>
      )}
    </Shell>
  )
}

/** Platform guest page: /portal/:slug[?t=…]. */
function LiveGuestPortal() {
  const { slug } = useParams()
  const navigate = useNavigate()
  const { db } = useAppConfig()
  const { confirm, dialog } = useConfirmDialog()
  const [params] = useSearchParams()
  const linkToken = params.get('t')
  const [token] = useState(() => {
    if (linkToken) guest.rememberLink(slug, linkToken)
    return linkToken || guest.savedLink(slug)
  })
  const [visit, setVisit] = useState(() => guest.savedVisit(slug))
  const [view, setView] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  // The personal link is not left in the address bar or browser history (P2).
  useEffect(() => {
    if (linkToken) navigate(`/portal/${encodeURIComponent(slug)}`, { replace: true })
  }, [navigate, slug, linkToken])

  useEffect(() => {
    const onVisit = (e) => { if (e.detail === slug) setVisit(guest.savedVisit(slug)) }
    window.addEventListener('nidus:portal-visit', onVisit)
    return () => window.removeEventListener('nidus:portal-visit', onVisit)
  }, [slug])

  const load = useCallback(async () => {
    if (!visit) return
    setError('')
    try {
      const res = await guest.getView(db, visit)
      if (!res?.ok) { guest.forgetVisit(slug); setVisit(''); setView(null); if (res?.reason === 'visit_ended') setNotice(reasonText('visit_ended')); return }
      setView(res)
    } catch (e) {
      setError(e.message)
    }
  }, [db, visit, slug])

  useEffect(() => {
    let cancelled = false
    Promise.resolve().then(() => { if (!cancelled) load() })
    return () => { cancelled = true }
  }, [load])

  const openFile = async (kind, file) => {
    setError('')
    try {
      window.open(await guest.fileLink(db, visit, kind, file.id), '_blank', 'noopener')
    } catch (e) {
      if (e.code === 'visit_ended') { guest.forgetVisit(slug); setVisit('') }
      setError(e.message)
    }
  }

  const decide = async (milestone, decision, comment) => {
    const party = (view.wording?.party || 'client').toLowerCase()
    const ok = await confirm({
      title: `${decision === 'accept' ? 'Accept' : 'Reject'} ${milestone.name}?`,
      message: decision === 'accept'
        ? `You confirm, as the ${party}, that this milestone is complete. Your comment is kept with the decision.`
        : 'The project manager is told and the milestone is reopened. Your comment is kept with the decision.',
      confirmLabel: decision === 'accept' ? 'Accept' : 'Reject',
      danger: decision === 'reject',
    })
    if (!ok) return
    setError('')
    try {
      await guest.decide(db, visit, milestone.signoff.id, decision, comment)
      setNotice(decision === 'accept' ? `Thank you. ${milestone.name} is accepted.` : `Thank you. ${milestone.name} is rejected and the project manager has been told.`)
      await load()
    } catch (e) {
      setError(e.message)
      await load()
    }
  }

  const signOut = async () => {
    try { await guest.signOut(db, visit) } catch { /* the visit ends on this device anyway */ }
    guest.forgetVisit(slug)
    setVisit('')
    setView(null)
    setNotice('You are signed out.')
  }

  if (!visit) {
    return (
      <>
        {notice && <p role="status" className="max-w-4xl mx-auto px-4 pt-4 text-sm text-gray-700 dark:text-gray-300">{notice}</p>}
        <SignIn db={db} slug={slug} token={token} />
      </>
    )
  }
  if (!view) {
    return <Shell>{error ? <ErrorLine message={error} /> : <p className={muted}>Loading…</p>}</Shell>
  }
  return (
    <>
      {(notice || error) && (
        <div className="max-w-4xl mx-auto px-4 pt-4 space-y-1">
          {notice && <p role="status" className="text-sm text-green-800 dark:text-green-200">{notice}</p>}
          <ErrorLine message={error} />
        </div>
      )}
      <PortalView view={view} onDecide={decide} onOpenFile={openFile} onOpenReport={(r) => guest.openReport(db, visit, r.id).catch(() => {})} onSignOut={signOut} />
      {dialog}
    </>
  )
}

/** Simulator "View as client": <portal>/preview. */
function PreviewGuestPortal() {
  const { id } = useParams()
  const { db } = useAppConfig()
  const [view, setView] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    resolvePortal(db, id)
      .then((p) => (p ? getPreview(db, p.id) : Promise.reject(new Error('This portal could not be found.'))))
      .then((res) => { if (!cancelled) setView(res) })
      .catch((e) => { if (!cancelled) setError(e.message) })
    return () => { cancelled = true }
  }, [db, id])

  return (
    <div>
      <div className="max-w-4xl mx-auto px-4 pt-4"><BackButton label="Back to the portal set-up" /></div>
      {error && <div className="max-w-4xl mx-auto px-4"><ErrorLine message={error} /></div>}
      {view ? <PortalView view={view} preview onDecide={() => {}} onOpenFile={() => {}} /> : !error && <p className={`p-8 ${muted}`}>Loading…</p>}
    </div>
  )
}

export default function GuestPortalPage({ preview = false }) {
  return preview ? <PreviewGuestPortal /> : <LiveGuestPortal />
}
