/* global TextEncoder, TextDecoder, btoa, atob, crypto */
/**
 * v1374 — sealed ledger tokens (plan decision 1). Access and refresh tokens of a Xero / Sage connection are stored
 * in public.ledger_connection_tokens.token_box only in this sealed form: AES-256-GCM with the key in the Edge
 * Function secret LEDGER_TOKEN_KEY (32 random bytes, base64). Only ledger-connect and the background worker hold
 * the key; the database never sees a token in clear.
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

/** Import the raw key; throws a plain message when the secret is missing or the wrong size. */
export async function importKey(base64Key) {
  if (!base64Key) throw new Error('LEDGER_TOKEN_KEY is not set')
  let raw
  try { raw = fromB64(String(base64Key).trim()) } catch { throw new Error('LEDGER_TOKEN_KEY is not valid base64') }
  if (raw.length !== 32) throw new Error('LEDGER_TOKEN_KEY must be 32 bytes (base64 of 32 random bytes)')
  return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])
}

export async function seal(value, base64Key) {
  const key = await importKey(base64Key)
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(value)))
  return `v1.${toB64(iv)}.${toB64(new Uint8Array(data))}`
}

export async function open(box, base64Key) {
  const parts = String(box || '').split('.')
  if (parts.length !== 3 || parts[0] !== 'v1') throw new Error('The stored ledger token is not in a known format')
  const key = await importKey(base64Key)
  const data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(parts[1]) }, key, fromB64(parts[2]))
  return JSON.parse(dec.decode(data))
}
