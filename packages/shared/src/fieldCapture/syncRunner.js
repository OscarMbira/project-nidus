/**
 * v1369 — Offline field capture: one sync run (F7).
 *
 *   1. Records and task updates first, in batches of up to 50, oldest first (text gets through on a weak signal).
 *   2. Then photos one at a time; a photo that fails on a dropped connection or a busy server stays waiting and
 *      is sent again; photos already sent are not re-sent. "Photos on Wi-Fi only" holds photos back on mobile data.
 *   3. Then each offline pack is refreshed, sent items older than 7 days are removed, and the counts are reported.
 * A network failure stops the run and leaves items waiting; nothing is lost.
 */
import { applyResult, isPrunable, summariseOutbox, toApplyPayload, RECORD_KINDS } from './outbox.js'
import { applyChanges, getPack, isNetworkError, isTransientError, reportStatus, uploadPhoto } from './fieldCaptureService.js'
import { usedBytes } from './storageBudget.js'

export const BATCH_SIZE = 50

/** true / false when the browser can tell, null when it cannot (Safari, Firefox). */
export function onWifi(nav = typeof navigator !== 'undefined' ? navigator : null) {
  const type = nav?.connection?.type
  if (!type) return null
  return type === 'wifi' || type === 'ethernet'
}

const byCreated = (a, b) => String(a.created_at).localeCompare(String(b.created_at))

/**
 * @param {{ db: object, store: object, app: string, deviceId?: string, deviceLabel?: string, wifiOnly?: boolean,
 *           offlineProjectIds?: string[], refreshPacks?: boolean, onProgress?: (s: object) => void }} opts
 * @returns {Promise<{ sent: number, attention: number, photosSent: number, photosHeld: boolean, stopped: string|null }>}
 */
export async function runSync({
  db, store, app, deviceId, deviceLabel, wifiOnly = false, offlineProjectIds = [], refreshPacks = true, onProgress,
}) {
  const out = { sent: 0, attention: 0, photosSent: 0, photosHeld: false, stopped: null }
  const progress = (step) => onProgress && onProgress({ ...out, step })

  // ── 1. Records and task updates ──
  let items = (await store.allItems()).filter((i) => RECORD_KINDS.includes(i.kind) && (i.state === 'waiting' || i.state === 'sending'))
  items.sort(byCreated)
  for (let start = 0; start < items.length && !out.stopped; start += BATCH_SIZE) {
    const batch = items.slice(start, start + BATCH_SIZE)
    for (const i of batch) await store.putItem({ ...i, state: 'sending' })
    progress('records')
    let answer
    try {
      answer = await applyChanges(db, batch.map(toApplyPayload))
    } catch (err) {
      for (const i of batch) await store.putItem({ ...i, state: 'waiting' })
      out.stopped = isNetworkError(err) ? 'offline' : isTransientError(err) ? 'busy' : (err.message || 'error')
      if (!isTransientError(err)) {
        // The whole call was refused (e.g. the module was switched off): every item needs attention.
        for (const i of batch) await store.putItem({ ...i, state: 'attention', reason: 'error', message: err.message })
        out.attention += batch.length
      }
      break
    }
    const results = new Map((answer?.results || []).map((r) => [String(r.client_id), r]))
    for (const i of batch) {
      const next = applyResult(i, results.get(String(i.client_id)))
      await store.putItem(next)
      if (next.state === 'sent') out.sent += 1
      if (next.state === 'attention') out.attention += 1
    }
  }

  // ── 2. Photos, one at a time ──
  if (!out.stopped) {
    const wifi = onWifi()
    const holdPhotos = wifiOnly && wifi !== true
    const photos = (await store.allItems()).filter((i) => i.kind === 'photo' && (i.state === 'waiting' || i.state === 'sending')).sort(byCreated)
    if (holdPhotos && photos.length > 0) out.photosHeld = true
    for (const p of holdPhotos ? [] : photos) {
      progress('photos')
      const stored = await store.getPhoto(p.client_id)
      if (!stored?.blob) {
        await store.putItem({ ...p, state: 'attention', reason: 'error', message: 'The photo is no longer on this device.' })
        out.attention += 1
        continue
      }
      try {
        await store.putItem({ ...p, state: 'sending' })
        await uploadPhoto(db, p.path, stored.blob)
        await store.putItem({ ...p, state: 'sent', sent_at: new Date().toISOString(), attempts: (p.attempts || 0) + 1 })
        await store.deletePhoto(p.client_id)
        out.photosSent += 1
      } catch (err) {
        if (isTransientError(err)) {
          // Dropped connection or a busy server: keep it waiting; the next sync sends it again.
          await store.putItem({ ...p, state: 'waiting', attempts: (p.attempts || 0) + 1 })
          out.stopped = isNetworkError(err) ? 'offline' : 'busy'
          break
        }
        await store.putItem({ ...p, state: 'attention', reason: 'error', message: err.message || 'The photo could not be uploaded.' })
        out.attention += 1
      }
    }
  }

  // ── 3. Refresh packs, prune, report ──
  if (!out.stopped && refreshPacks) {
    progress('packs')
    for (const projectId of offlineProjectIds) {
      try {
        const pack = await getPack(db, projectId)
        if (pack?.project?.id) await store.putPack({ ...pack, refreshed_at: new Date().toISOString() })
      } catch (err) {
        if (isTransientError(err)) { out.stopped = isNetworkError(err) ? 'offline' : 'busy'; break }
        // Project no longer available (access removed, module off): drop its pack.
        await store.deletePack(projectId)
      }
    }
    const kept = new Set(offlineProjectIds.map(String))
    for (const pack of await store.allPacks()) {
      if (!kept.has(String(pack.project?.id))) await store.deletePack(pack.project.id)
    }
  }
  const all = await store.allItems()
  for (const i of all) if (isPrunable(i)) await store.deleteItem(i.client_id)

  if (!out.stopped && deviceId) {
    try {
      const remaining = await store.allItems()
      const s = summariseOutbox(remaining)
      const used = usedBytes({ packs: await store.allPacks(), items: remaining, photos: await store.allPhotos() })
      await reportStatus(db, { app, deviceId, deviceLabel, waiting: s.waiting, attention: s.attention, oldest: s.oldest, packBytes: used.total })
    } catch {
      // Counts are informational; a failed report is retried next sync.
    }
  }
  progress('done')
  return out
}
