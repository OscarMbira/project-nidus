/* global URLSearchParams, AbortController, setTimeout, clearTimeout, btoa */
/**
 * v1375 — small HTTP helper for the tracker adapters (Jira Cloud, Azure DevOps). Every call goes through an
 * injectable fetch (tests use a fake), has a time-out, and turns a failure into a TrackerError whose `kind` tells
 * the caller what to do:
 *   auth     — the tracker refused the sign-in or token (401 / 403 / invalid_grant; Azure DevOps answers 203 with a
 *              sign-in page for a bad token): the connection needs reconnecting / a new token
 *   gone     — the item or hook no longer exists (404 / 410)
 *   retry    — busy, rate-limited, server error or network: try again later
 *   refused  — the tracker rejected this change (other 4xx): show its message, do not retry
 */
export const TIMEOUT_MS = 20_000

export class TrackerError extends Error {
  constructor(kind, message, status = 0, detail = null) {
    super(message)
    this.kind = kind
    this.status = status
    this.detail = detail
  }
}

export function kindForStatus(status) {
  if (status === 401 || status === 403 || status === 203) return 'auth'
  if (status === 404 || status === 410) return 'gone'
  if (status === 408 || status === 409 || status === 423 || status === 429 || status >= 500) return 'retry'
  return 'refused'
}

/** A short readable message from a Jira / Azure DevOps / OAuth error body. */
export function trackerMessage(data, fallback) {
  if (!data || typeof data !== 'object') return fallback
  const jiraMessages = [...(data.errorMessages || []), ...Object.values(data.errors || {})].filter(Boolean)
  if (jiraMessages.length) return jiraMessages.join(' ')
  return data.message || data.error_description || data.error || fallback
}

export const basicPat = (pat) => `Basic ${btoa(`:${pat}`)}`

export async function request(fetchFn, url, { method = 'GET', token, basic, headers = {}, json, form, contentType } = {}) {
  const init = { method, headers: { Accept: 'application/json', ...headers } }
  if (token) init.headers.Authorization = `Bearer ${token}`
  if (basic) init.headers.Authorization = basic
  if (json !== undefined) {
    init.headers['Content-Type'] = contentType || 'application/json'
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
    throw new TrackerError('retry', `The tracker could not be reached: ${err?.message || err}`)
  } finally {
    if (timer) clearTimeout(timer)
  }
  const text = typeof res.text === 'function' ? await res.text() : ''
  let data = null
  try { data = text ? JSON.parse(text) : null } catch { data = null }
  if (!res.ok || res.status === 203) {
    const kind = data?.error === 'invalid_grant' ? 'auth' : kindForStatus(res.status)
    const fallback = res.status === 203 ? 'The tracker did not accept the token' : `The tracker answered ${res.status}`
    throw new TrackerError(kind, trackerMessage(data, fallback), res.status, data)
  }
  return data
}
