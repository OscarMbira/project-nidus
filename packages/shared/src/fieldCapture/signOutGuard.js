/**
 * v1369 — sign-out guard (F9): signing out wipes this device's offline data, so with changes still waiting the
 * person chooses Sync now or Discard first. The status badge registers the dialog; every sign-out button calls
 * `confirmSignOut()` before signing out and stops when it returns false. With no guard registered (module off,
 * nothing waiting) it resolves true at once.
 */
let guard = null

/** @param {(() => Promise<boolean>) | null} fn */
export function setSignOutGuard(fn) {
  guard = fn
  return () => { if (guard === fn) guard = null }
}

export async function confirmSignOut() {
  if (!guard) return true
  try {
    return Boolean(await guard())
  } catch {
    return true
  }
}
