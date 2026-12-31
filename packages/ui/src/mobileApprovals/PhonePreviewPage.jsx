/**
 * v1370 — Simulator phone preview (M13): every phone notification, WhatsApp, SMS and email the real system would
 * send the learner. Nothing leaves Nidus and no allowance is used. /simulator/phone-preview
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { useModuleAccess } from '@nidus/shared/hooks/useModuleAccess.js'
import * as api from '@nidus/shared/mobileApprovals/mobileApprovalsService.js'
import SimpleRecordList from '../SimpleRecordList'
import { ErrorLine, MODULE_CODE, ModuleOff, PageTitle, formatWhen, muted, panel } from './common.jsx'

export const CHANNEL_LABELS = { push: 'Phone notification', whatsapp: 'WhatsApp', sms: 'SMS', email: 'Email' }
const CHANNEL_TONES = {
  push: 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200',
  whatsapp: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200',
  sms: 'bg-purple-100 text-purple-800 dark:bg-purple-900/40 dark:text-purple-200',
  email: 'bg-gray-100 text-gray-800 dark:bg-gray-800 dark:text-gray-200',
}

/** Message body as shown: the {link} placeholder is already a path; show it as the site would. */
export function previewBody(row) {
  return String(row?.body || '').replace(/\{link\}/g, row?.link || '')
}

export default function PhonePreviewPage() {
  const { db } = useAppConfig()
  const navigate = useNavigate()
  const access = useModuleAccess(MODULE_CODE)
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [open, setOpen] = useState(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const data = await api.getPreview(db)
      setRows(data?.rows || [])
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }, [db])

  useEffect(() => {
    if (!access.available || !db) return undefined
    let cancelled = false
    Promise.resolve().then(() => { if (!cancelled) load() })
    return () => { cancelled = true }
  }, [access.available, db, load])

  const show = async (row) => {
    setOpen(row)
    if (!row.read) {
      try {
        await api.markPreviewRead(db, row.id)
        setRows((all) => all.map((r) => (r.id === row.id ? { ...r, read: true } : r)))
      } catch { /* reading is best-effort */ }
    }
  }

  const columns = useMemo(() => [
    { key: 'created_at', label: 'Received', primary: true, render: (r) => formatWhen(r.created_at), sortValue: (r) => -new Date(r.created_at).getTime() },
    {
      key: 'channel',
      label: 'Channel',
      render: (r) => <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${CHANNEL_TONES[r.channel] || CHANNEL_TONES.email}`}>{CHANNEL_LABELS[r.channel] || r.channel}</span>,
      sortValue: (r) => CHANNEL_LABELS[r.channel] || r.channel,
    },
    { key: 'title', label: 'Title', render: (r) => <span className={r.read ? '' : 'font-semibold'}>{r.title}</span>, sortValue: (r) => r.title },
    { key: 'project_code', label: 'Project' },
    { key: 'body', label: 'Message', render: (r) => previewBody(r), sortValue: (r) => previewBody(r) },
  ], [])

  return (
    <div className="text-gray-900 dark:text-gray-100 px-4 py-6">
      <div className="max-w-5xl mx-auto space-y-4">
        <PageTitle title="Phone preview" subtitle="What the real system would send to your phone and inbox. Nothing leaves Nidus." />
        {!access.loading && !access.available && <ModuleOff />}
        <ErrorLine message={error} />
        {open && (
          <section className={`${panel} p-4 space-y-2`} aria-label="Message">
            <p className={`text-xs ${muted}`}>{CHANNEL_LABELS[open.channel] || open.channel} · {formatWhen(open.created_at)}</p>
            <h2 className="font-semibold">{open.title}</h2>
            <p className="text-sm whitespace-pre-line break-words">{previewBody(open)}</p>
            <div className="flex gap-2">
              {open.link && <button type="button" className="text-sm text-blue-700 dark:text-blue-300 underline" onClick={() => navigate(open.link)}>Open link</button>}
              <button type="button" className="text-sm text-gray-600 dark:text-gray-300 underline" onClick={() => setOpen(null)}>Close</button>
            </div>
          </section>
        )}
        {access.available && (
          <SimpleRecordList
            pageId="simulator-phone-preview"
            columns={columns}
            rows={rows}
            loading={loading}
            emptyText="No messages yet. When a practice approval is waiting for you, it appears here."
            searchPlaceholder="Search messages…"
            exportBaseName="Phone preview"
            onRowClick={show}
          />
        )}
      </div>
    </div>
  )
}
