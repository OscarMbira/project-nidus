/**
 * v1369 — one photo: from the device while it waits to upload, otherwise a short-lived signed link (F3).
 */
import { useEffect, useState } from 'react'
import { ImageOff } from 'lucide-react'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { useFieldCapture } from '@nidus/shared/fieldCapture/FieldCaptureContext.jsx'
import { signedPhotoUrl } from '@nidus/shared/fieldCapture/fieldCaptureService.js'

export default function PhotoThumb({ entry, className = 'h-24 w-24', onOpen }) {
  const { db } = useAppConfig()
  const { getPhotoBlob, offlineMode } = useFieldCapture()
  const [url, setUrl] = useState(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    let objectUrl = null
    ;(async () => {
      const blob = entry?.photo_id ? await getPhotoBlob(entry.photo_id) : null
      if (cancelled) return
      if (blob) {
        objectUrl = URL.createObjectURL(blob)
        setUrl(objectUrl)
        return
      }
      if (offlineMode || !entry?.path || !db) { setFailed(true); return }
      const signed = await signedPhotoUrl(db, entry.path)
      if (cancelled) return
      if (signed) setUrl(signed)
      else setFailed(true)
    })().catch(() => { if (!cancelled) setFailed(true) })
    return () => {
      cancelled = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [entry?.photo_id, entry?.path, db, getPhotoBlob, offlineMode])

  const alt = entry?.caption || 'Photo'
  if (failed) {
    return (
      <div className={`${className} flex flex-col items-center justify-center rounded-md border border-dashed border-gray-300 dark:border-gray-600 text-xs text-gray-500 dark:text-gray-400`} title="Shown when online">
        <ImageOff className="h-5 w-5" aria-hidden="true" />
        <span className="sr-only">{alt}</span>
      </div>
    )
  }
  if (!url) return <div className={`${className} animate-pulse rounded-md bg-gray-100 dark:bg-gray-800`} aria-label="Loading photo" />
  const img = <img src={url} alt={alt} className={`${className} rounded-md object-cover`} loading="lazy" />
  if (!onOpen) return img
  return <button type="button" onClick={() => onOpen(url)} className="rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500">{img}</button>
}
