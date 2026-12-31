import { useEffect, useState } from 'react'
import { OFFLINE_SAVE_MESSAGE } from './useOfflineQueue.js'

/**
 * v1369 F10 — Save needs a connection on pages that are not offline-capable.
 *
 *   const { canSave, offlineMessage } = useOnlineSave()
 *   <button disabled={saving || !canSave} title={offlineMessage || undefined}>Save</button>
 *   {offlineMessage && <p role="status">{offlineMessage}</p>}
 *
 * Pass `practiseOffline` (from useFieldCapture()) in the Simulator so "Practise offline" behaves like no signal.
 */
export function useOnlineSave({ practiseOffline = false } = {}) {
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine !== false)
  useEffect(() => {
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [])
  const canSave = online && !practiseOffline
  return { online, canSave, offlineMessage: canSave ? null : OFFLINE_SAVE_MESSAGE }
}
