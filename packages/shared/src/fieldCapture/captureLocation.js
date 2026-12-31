/**
 * v1369 — Offline field capture: the phone's position (F4).
 *
 * Asked only when the register records location. The browser asks the person once; if they refuse, or no fix
 * arrives in time, the record is saved without a location. Never throws.
 */

export const LOCATION_TIMEOUT_MS = 15000

/** @returns {Promise<{ lat: number, lng: number, accuracy_m: number } | null>} */
export function captureLocation({ timeoutMs = LOCATION_TIMEOUT_MS, geolocation } = {}) {
  const geo = geolocation || (typeof navigator !== 'undefined' ? navigator.geolocation : null)
  if (!geo || typeof geo.getCurrentPosition !== 'function') return Promise.resolve(null)
  return new Promise((resolve) => {
    let done = false
    const finish = (v) => { if (!done) { done = true; resolve(v) } }
    const timer = setTimeout(() => finish(null), timeoutMs + 1000)
    try {
      geo.getCurrentPosition(
        (pos) => {
          clearTimeout(timer)
          finish({
            lat: Math.round(pos.coords.latitude * 1e6) / 1e6,
            lng: Math.round(pos.coords.longitude * 1e6) / 1e6,
            accuracy_m: Math.round((pos.coords.accuracy || 0) * 10) / 10,
          })
        },
        () => { clearTimeout(timer); finish(null) },
        { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 60000 },
      )
    } catch {
      clearTimeout(timer)
      finish(null)
    }
  })
}

/** Link that opens the position in a map (no map inside Nidus — PRD scope). */
export function mapLink(lat, lng) {
  if (lat === null || lat === undefined || lng === null || lng === undefined) return null
  return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=18/${lat}/${lng}`
}

export function formatLocation(loc) {
  if (!loc || loc.lat === null || loc.lat === undefined) return 'No location'
  const acc = loc.accuracy_m !== null && loc.accuracy_m !== undefined ? ` (±${Math.round(loc.accuracy_m)} m)` : ''
  return `${Number(loc.lat).toFixed(5)}, ${Number(loc.lng).toFixed(5)}${acc}`
}
