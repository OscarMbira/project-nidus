/**
 * v1369 — the dialog behind `confirmSignOut()` (F9). Signing out clears this device's offline data, so with changes
 * still waiting the person chooses: Sync now (sign out once everything is sent), Discard and sign out, or Cancel.
 * Rendered by FieldCaptureStatusBadge, so each app mounts it once.
 */
import { useEffect, useRef, useState } from 'react'
import { useFieldCapture } from '@nidus/shared/fieldCapture/FieldCaptureContext.jsx'
import { setSignOutGuard } from '@nidus/shared/fieldCapture/signOutGuard.js'
import { muted, primaryBtn, secondaryBtn } from './common.jsx'

export default function FieldCaptureSignOutGuard() {
  const fc = useFieldCapture()
  const fcRef = useRef(fc)
  const resolver = useRef(null)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  useEffect(() => { fcRef.current = fc })

  useEffect(() => setSignOutGuard(() => {
    const cur = fcRef.current
    if (!cur.moduleOn || cur.summary.unsynced === 0) return Promise.resolve(true)
    setMessage('')
    setOpen(true)
    return new Promise((resolve) => { resolver.current = resolve })
  }), [])

  const finish = (ok) => {
    setOpen(false)
    setBusy(false)
    const r = resolver.current
    resolver.current = null
    if (r) r(ok)
  }

  const syncFirst = async () => {
    setBusy(true)
    setMessage('')
    try {
      await fcRef.current.syncNow()
    } catch {
      /* counted below */
    }
    // Let the provider re-read the queue before judging.
    await new Promise((res) => setTimeout(res, 300))
    if (fcRef.current.summary.unsynced === 0) { finish(true); return }
    setBusy(false)
    setMessage(fcRef.current.offlineMode
      ? 'There is no signal. Sync when you are back online, or discard the changes.'
      : `${fcRef.current.summary.unsynced} change(s) could not be sent. Open Offline & sync to see why.`)
  }

  if (!open) return null
  const n = fc.summary.unsynced
  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-labelledby="fc-signout-title">
      <div className="w-full max-w-md rounded-xl border border-gray-200 bg-white p-5 shadow-xl dark:border-gray-700 dark:bg-gray-900">
        <h2 id="fc-signout-title" className="text-lg font-semibold text-gray-900 dark:text-white">Changes not synced</h2>
        <p className={`mt-2 text-sm ${muted}`}>
          {n} change(s) on this device have not synced. Signing out clears them from this device.
        </p>
        {message && <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-300">{message}</p>}
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <button type="button" className={secondaryBtn} disabled={busy} onClick={() => finish(false)}>Cancel</button>
          <button type="button" className={`${secondaryBtn} text-red-700 dark:text-red-300`} disabled={busy} onClick={() => finish(true)} data-testid="fc-signout-discard">
            Discard and sign out
          </button>
          <button type="button" className={primaryBtn} disabled={busy || fc.offlineMode} onClick={syncFirst} data-testid="fc-signout-sync">
            {busy ? 'Syncing…' : 'Sync now'}
          </button>
        </div>
      </div>
    </div>
  )
}
