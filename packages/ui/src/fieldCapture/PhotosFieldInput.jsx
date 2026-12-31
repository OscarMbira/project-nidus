/**
 * v1369 — "Photos" register field (F3): take with the camera or pick from the gallery, a caption on each.
 *
 * Each photo is shrunk on the device (long side from the organisation's settings, default 1600 px) and kept there
 * until its record is saved; then it uploads on the next sync, after the record. With the register's location
 * switch on, the position is saved with each photo (F4). The value is an array of photo entries:
 *   { photo_id, path, caption, taken_at, lat, lng, accuracy_m, width, height, bytes }
 * The form passes `onPhotosAdded` so it can queue the uploads when it saves, and discard them when cancelled.
 */
import { useRef, useState } from 'react'
import { Camera, ImagePlus, MapPin, Trash2 } from 'lucide-react'
import { useFieldCapture } from '@nidus/shared/fieldCapture/FieldCaptureContext.jsx'
import { captureLocation, mapLink } from '@nidus/shared/fieldCapture/captureLocation.js'
import PhotoThumb from './PhotoThumb.jsx'
import { inputClass, muted, smallBtn } from './common.jsx'

export default function PhotosFieldInput({
  id,
  value,
  onChange,
  projectId,
  recordLocation = false,
  label = 'Photos',
  max,
  disabled = false,
  onPhotosAdded,
}) {
  const fc = useFieldCapture()
  const photos = Array.isArray(value) ? value : []
  const limit = Number(max || fc.settings?.photos_per_field || 10)
  const cameraRef = useRef(null)
  const galleryRef = useRef(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  if (!fc.moduleOn) {
    return (
      <p className={`rounded-lg border border-dashed border-gray-300 dark:border-gray-600 px-3 py-2 text-sm ${muted}`}>
        Photos need offline field capture, which is not switched on for your organisation.
      </p>
    )
  }
  if (!projectId) {
    return <p className={`text-sm ${muted}`}>Choose the project first; photos are kept with the project.</p>
  }

  const full = fc.level === 'full'
  const addFiles = async (fileList) => {
    const files = Array.from(fileList || [])
    if (files.length === 0) return
    setError('')
    if (photos.length + files.length > limit) {
      setError(`Up to ${limit} photos in this field.`)
      return
    }
    setBusy(true)
    try {
      const location = recordLocation ? await captureLocation() : null
      const added = []
      for (const file of files) {
        added.push(await fc.addPhoto({ file, projectId, location }))
      }
      onChange([...photos, ...added])
      if (onPhotosAdded) onPhotosAdded(added)
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
      if (cameraRef.current) cameraRef.current.value = ''
      if (galleryRef.current) galleryRef.current.value = ''
    }
  }

  const setCaption = (photoId, caption) => onChange(photos.map((p) => (p.photo_id === photoId ? { ...p, caption } : p)))
  const remove = (photoId) => onChange(photos.filter((p) => p.photo_id !== photoId))

  return (
    <div id={id} className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={smallBtn} disabled={disabled || busy || full || photos.length >= limit} onClick={() => cameraRef.current?.click()}>
          <Camera className="h-4 w-4" aria-hidden="true" /> Take photo
        </button>
        <button type="button" className={smallBtn} disabled={disabled || busy || full || photos.length >= limit} onClick={() => galleryRef.current?.click()}>
          <ImagePlus className="h-4 w-4" aria-hidden="true" /> From gallery
        </button>
        <span className={`text-xs ${muted}`}>{photos.length} of {limit}{busy ? ' · shrinking…' : ''}</span>
        <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" aria-label={`${label}: take photo`} data-help="exempt"
          onChange={(e) => addFiles(e.target.files)} />
        <input ref={galleryRef} type="file" accept="image/*" multiple className="hidden" aria-label={`${label}: choose photos`} data-help="exempt"
          onChange={(e) => addFiles(e.target.files)} />
      </div>
      {full && <p role="alert" className="text-xs text-red-700 dark:text-red-300">This device has reached its offline storage limit. Sync before adding more photos.</p>}
      {error && <p role="alert" className="text-xs text-red-700 dark:text-red-300">{error}</p>}
      {photos.length > 0 && (
        <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {photos.map((p, i) => (
            <li key={p.photo_id} className="flex gap-3 rounded-lg border border-gray-200 dark:border-gray-700 p-2">
              <PhotoThumb entry={p} />
              <div className="flex-1 min-w-0 space-y-1">
                <input
                  type="text"
                  className={inputClass}
                  value={p.caption || ''}
                  maxLength={200}
                  placeholder="Caption, e.g. North wall, crack near window"
                  aria-label={`Caption for photo ${i + 1}`}
                  data-help="exempt"
                  disabled={disabled}
                  onChange={(e) => setCaption(p.photo_id, e.target.value)}
                />
                <div className={`flex items-center gap-2 text-xs ${muted}`}>
                  {p.lat !== null && p.lat !== undefined ? (
                    <a href={mapLink(p.lat, p.lng)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-blue-700 dark:text-blue-300 hover:underline">
                      <MapPin className="h-3 w-3" aria-hidden="true" /> Map
                    </a>
                  ) : <span>No location</span>}
                  <button type="button" className="ml-auto inline-flex items-center gap-1 text-red-700 dark:text-red-300 hover:underline" disabled={disabled}
                    onClick={() => remove(p.photo_id)} aria-label={`Remove photo ${i + 1}`}>
                    <Trash2 className="h-3 w-3" aria-hidden="true" /> Remove
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
