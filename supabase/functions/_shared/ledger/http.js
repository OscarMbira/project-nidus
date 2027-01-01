/* global URLSearchParams, AbortController, setTimeout, clearTimeout */
/**
 * v1374 — small HTTP helper for the ledger adapters. Every call goes through an injectable fetch (tests use a
 * fake), has a time-out, and turns a failure into a LedgerError whose `kind` tells the caller what to do:
 *   auth     — the ledger refused the sign-in (401 / invalid_grant): the connection needs reconnecting
 *   retry    — busy, rate-limited, server error or network: try again later
 *   refused  — the ledger rejected this document (4xx validation): show the ledger's message, do not retry
 */
export const TIMEOUT_MS = 20_000

export class LedgerError extends Error {
  constructor(kind, message, status = 0, detail = null) {
    super(message)
    this.kind = kind
    this.status = status
    this.detail = detail
  }
}

export function kindForStatus(status) {
  if (status === 401 || status === 403) return 'auth'
  if (status === 408 || status === 409 || status === 423 || status === 429 || status >= 500) return 'retry'
  return 'refused'
}

/** Pull a short readable message out of a ledger's error body (Xero / Sage / OAuth shapes). */
export function ledgerMessage(data, fallback) {
  if (!data || typeof data !== 'object') return fallback
  const xeroValidation = data.Elements?.flatMap?.((e) => (e.ValidationErrors || []).map((v) => v.Message)) || []
  if (xeroValidation.length) return xeroValidation.join(' ')
  if (Array.isArray(data) && data[0]?.$message) return data.map((e) => e.$message).join(' ')
  return data.Message || data.Detail || data.error_description || data.message || data.error || fallback
}

export async function request(fetchFn, url, { method = 'GET', token, headers = {}, json, form } = {}) {
  const init = { method, headers: { Accept: 'application/json', ...headers } }
  if (token) init.headers.Authorization = `Bearer ${token}`
  if (json !== undefined) {
    init.headers['Content-Type'] = 'application/json'
    init.body = JSON.stringify(json)
  } else if (form) {
    init.headers['Content-Type'] = 'application/x-www-form-urlencoded'
    init.body = new URLSearchParams(form).toString()
  }
  const controller = typeof AbortController === 'function' ? new AbortController() : null
  const timer = controller ? setTimeout(() => controller.abort(), TIMEOUT_MS) : null
  if (controller) init.signal = controller.signal
  let res
  try {
    res = await fetchFn(url, init)
  } catch (err) {
    throw new LedgerError('retry', `The ledger could not be reached: ${err?.message || err}`)
  } finally {
    if (timer) clearTimeout(timer)
  }
  const text = typeof res.text === 'function' ? await res.text() : ''
  let data = null
  try { data = text ? JSON.parse(text) : null } catch { data = null }
  if (!res.ok) {
    const kind = data?.error === 'invalid_grant' ? 'auth' : kindForStatus(res.status)
    throw new LedgerError(kind, ledgerMessage(data, `The ledger answered ${res.status}`), res.status, data)
  }
  return data
}
