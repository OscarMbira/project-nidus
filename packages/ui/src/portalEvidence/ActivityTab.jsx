/**
 * v1371 — Activity tab (P13, Platform): guest sign-ins, decisions and reports opened, newest first (the owner's
 * order for a history log — an exception to rule 40.1 recorded in the plan). Kept for 12 months.
 */
import { useEffect, useState } from 'react'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { getActivity } from '@nidus/shared/portalEvidence/portalService.js'
import SimpleRecordList from '../SimpleRecordList'
import { ErrorLine, muted } from './common.jsx'

const KIND_LABELS = { sign_in: 'Signed in', decision: 'Sign-off decision', report: 'Opened a report', file: 'Opened a file' }

export default function ActivityTab({ portal, dates }) {
  const { db, app } = useAppConfig()
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    getActivity(db, portal.id)
      .then((list) => { if (!cancelled) setRows(list) })
      .catch((e) => { if (!cancelled) { setError(e.message); setRows([]) } })
    return () => { cancelled = true }
  }, [db, portal.id])

  const columns = [
    { key: 'at', label: 'When', primary: true, render: (r) => dates.when(r.at), sortValue: (r) => -new Date(r.at).getTime() },
    { key: 'guest', label: 'Guest' },
    { key: 'kind', label: 'What', render: (r) => KIND_LABELS[r.kind] || r.kind, sortValue: (r) => KIND_LABELS[r.kind] || r.kind },
    { key: 'detail', label: 'Detail' },
  ]

  return (
    <section className="space-y-3" aria-label="Activity">
      <p className={`text-sm ${muted}`}>What guests did in the portal over the last 12 months, newest first.</p>
      <ErrorLine message={error} />
      <SimpleRecordList
        pageId={`${app}-portal-activity`}
        columns={columns}
        rows={rows || []}
        loading={rows === null}
        emptyText="No guest activity yet."
        searchPlaceholder="Search activity…"
        exportBaseName={`Portal activity ${portal.portal_name}`}
      />
    </section>
  )
}
