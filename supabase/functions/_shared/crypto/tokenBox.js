/* global TextEncoder, TextDecoder, btoa, atob, crypto */
/**
 * v1374 / v1375 — sealed third-party tokens. A connection's tokens are stored only in this sealed form:
 * AES-256-GCM with a key held in an Edge Function secret (32 random bytes, base64). Each feature has its own key
 * (LEDGER_TOKEN_KEY for accounting ledgers, TRACKER_TOKEN_KEY for Jira / Azure DevOps), so losing one key only
 * means reconnecting that feature's connections. The database never sees a token in clear.
 *
 * Format: "v1.<iv base64>.<ciphertext+tag base64>", the plain text being JSON.
 * Works with WebCrypto in Deno and in Node 20+ (tests).
 */

const enc = new TextEncoder()
const dec = new TextDecoder()

const toB64 = (bytes) => {
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s)
}
const fromB64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0))

/** A sealer bound to one secret name (used only in error messages; the key value is passed in). */
export function makeTokenBox(keyName, label = 'token') {
  async function importKey(base64Key) {
    if (!base64Key) throw new Error(`${keyName} is not set`)
    let raw
    try { raw = fromB64(String(base64Key).trim()) } catch { throw new Error(`${keyName} is not valid base64`) }
    if (raw.length !== 32) throw new Error(`${keyName} must be 32 bytes (base64 of 32 random bytes)`)
    return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])
  }

  async function seal(value, base64Key) {
    const key = await importKey(base64Key)
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(value)))
    return `v1.${toB64(iv)}.${toB64(new Uint8Array(data))}`
  }

  async function open(box, base64Key) {
    const parts = String(box || '').split('.')
    if (parts.length !== 3 || parts[0] !== 'v1') throw new Error(`The stored ${label} is not in a known format`)
    const key = await importKey(base64Key)
    const data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(parts[1]) }, key, fromB64(parts[2]))
    return JSON.parse(dec.decode(data))
  }

  return { importKey, seal, open }
}
