/* global URLSearchParams, btoa, TextEncoder, crypto */
/**
 * v1370 — Twilio request signature (X-Twilio-Signature): base64 HMAC-SHA1, keyed with the auth token, of the full
 * callback URL followed by every POST parameter name and value, sorted by name. Pure (Web Crypto), so it runs in
 * Deno and in Node tests.
 */
export function signatureBase(url, params) {
  const entries = params instanceof URLSearchParams ? [...params.entries()] : Object.entries(params || {})
  return entries
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .reduce((acc, [k, v]) => acc + k + v, String(url))
}

function toBase64(bytes) {
  let bin = ''
  for (const b of new Uint8Array(bytes)) bin += String.fromCharCode(b)
  return btoa(bin)
}

export async function twilioSignature(authToken, url, params) {
  const enc = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', enc.encode(String(authToken)), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign'])
  return toBase64(await crypto.subtle.sign('HMAC', key, enc.encode(signatureBase(url, params))))
}

/** Constant-time string compare. */
export function sameText(a, b) {
  const x = String(a || '')
  const y = String(b || '')
  if (!x || x.length !== y.length) return false
  let diff = 0
  for (let i = 0; i < x.length; i += 1) diff |= x.charCodeAt(i) ^ y.charCodeAt(i)
  return diff === 0
}

export async function verifyTwilioSignature(authToken, url, params, header) {
  if (!authToken || !header) return false
  return sameText(await twilioSignature(authToken, url, params), header)
}
