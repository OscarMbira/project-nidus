import { useEffect, useRef, useState } from 'react'
import toast from 'react-hot-toast'

/** v1369 F10: the honest message on pages that do not work offline. */
export const OFFLINE_SAVE_MESSAGE = 'You are offline. This page needs a connection to save.'

/**
 * Offline awareness for pages that are not offline-capable (v1369 F10).
 * Nothing is queued on these pages: saves need a connection, so the person is told so when the signal drops.
 * Offline saving exists only on the offline field capture pages, which check for clashes.
 * Pair with useOnlineSave() to disable Save while offline.
 */
export function useOfflineQueue({ showOfflineToast = true } = {}) {
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  )
  const warnedRef = useRef(false)

  useEffect(() => {
    const goOffline = () => {
      setIsOffline(true)
      if (showOfflineToast && !warnedRef.current) {
        warnedRef.current = true
        toast(OFFLINE_SAVE_MESSAGE, { duration: 5000 })
      }
    }
    const goOnline = () => {
      setIsOffline(false)
      if (warnedRef.current) toast.success('You are back online.', { duration: 3000 })
      warnedRef.current = false
    }

    if (!navigator.onLine) goOffline()
    window.addEventListener('online', goOnline)
    window.addEventListener('offline', goOffline)

    return () => {
      window.removeEventListener('online', goOnline)
      window.removeEventListener('offline', goOffline)
    }
  }, [showOfflineToast])

  return { isOffline, offlineMessage: isOffline ? OFFLINE_SAVE_MESSAGE : null }
}
