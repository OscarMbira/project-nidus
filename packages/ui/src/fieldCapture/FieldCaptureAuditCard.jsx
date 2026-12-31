/**
 * v1369 — Audit tab card for a record or task changed through offline field capture (F4, F5, rule 63.1):
 * when it was captured on the device, when it synced, where (a map link) and from which device, plus the
 * values not chosen when a clash was resolved. Renders nothing when the record was never captured offline.
 */
import { useEffect, useState } from 'react'
import { MapPin } from 'lucide-react'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { useFieldCapture } from '@nidus/shared/fieldCapture/FieldCaptureContext.jsx'
import { getRecordHistory } from '@nidus/shared/fieldCapture/fieldCaptureService.js'
import { fieldLabel } from '@nidus/shared/fieldCapture/mergeFields.js'
import { formatLocation, mapLink } from '@nidus/shared/fieldCapture/captureLocation.js'
import { formatWhen, muted, panel } from './common.jsx'

function show(v) {
  if (v === null || v === undefined || v === '') return '—'
  if (Array.isArray(v)) return v.length && v[0]?.photo_id ? `${v.length} photo(s)` : v.join(', ')
  if (typeof v === 'object') return JSON.stringify(v)
  return String(v)
}

export default function FieldCaptureAuditCard({ kind = 'register', recordId, fields = [] }) {
  const { db } = useAppConfig()
  const fc = useFieldCapture()
  const [history, setHistory] = useState(null)

  useEffect(() => {
    if (!fc.moduleOn || fc.offlineMode || !recordId || !db) return undefined
    let cancelled = false
    getRecordHistory(db, kind, recordId).then((h) => { if (!cancelled) setHistory(h) }).catch(() => {})
    return () => { cancelled = true }
  }, [db, kind, recordId, fc.moduleOn, fc.offlineMode])

  const captures = history?.captures || []
  const clashes = history?.clashes || []
  if (captures.length === 0 && clashes.length === 0) return null
  return (
    <section className={`${panel} p-4 space-y-3`} aria-label="Offline capture">
      <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">Offline capture</h3>
      <ul className="space-y-2 text-sm">
        {captures.map((c, i) => (
          <li key={i} className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 border-b border-gray-100 dark:border-gray-800 pb-2 last:border-0">
            <span><span className={muted}>{c.action === 'created' ? 'Created' : 'Changed'} on the device: </span>{formatWhen(c.captured_at)}</span>
            <span><span className={muted}>Synced: </span>{formatWhen(c.synced_at)}</span>
            <span><span className={muted}>By: </span>{c.by || '—'}{c.device_label ? ` · ${c.device_label}` : ''}</span>
            <span>
              <span className={muted}>Where: </span>
              {c.lat !== null && c.lat !== undefined ? (
                <a href={mapLink(c.lat, c.lng)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-blue-700 dark:text-blue-300 hover:underline">
                  <MapPin className="h-3 w-3" aria-hidden="true" />{formatLocation(c)}
                </a>
              ) : 'No location'}
            </span>
          </li>
        ))}
      </ul>
      {clashes.length > 0 && (
        <div>
          <h4 className="text-xs font-semibold uppercase tracking-wide text-gray-600 dark:text-gray-300 mb-1">Clashes resolved</h4>
          <ul className="space-y-1 text-sm">
            {clashes.flatMap((c, i) => (c.fields || []).map((f, j) => (
              <li key={`${i}-${j}`}>
                {formatWhen(c.at)} · {c.by || '—'} · <strong>{fieldLabel(f.field, fields)}</strong>: kept “{show(f.chosen)}”, not chosen “{show(f.not_chosen)}”
              </li>
            )))}
          </ul>
        </div>
      )}
    </section>
  )
}
