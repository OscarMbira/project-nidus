/**
 * v1371 — the guest page's server calls (SQL v1725, Edge Function portal-file). Guests have no Nidus sign-in (P2):
 * the personal link (?t=) is kept on this device (localStorage, per portal) so later emails that link to
 * /portal/<name> still work here; the visit token is kept for the browser tab only (sessionStorage).
 * The db is the Platform client with the anon key (a signed-in team member opening the page works the same way).
 */
import { withTimeout } from '../utils/asyncUtils.js'
import { unwrap } from './portalService.js'

const RPC_TIMEOUT_MS = 30000
const linkKey = (slug) => `nidus:portal:link:${String(slug || '').toLowerCase()}`
const visitKey = (slug) => `nidus:portal:visit:${String(slug || '').toLowerCase()}`

function store(kind) {
  try {
    return kind === 'local' ? globalThis.localStorage : globalThis.sessionStorage
  } catch {
    return null
  }
}

export function rememberLink(slug, token) {
  if (token) store('local')?.setItem(linkKey(slug), token)
}
export function savedLink(slug) {
  return store('local')?.getItem(linkKey(slug)) || ''
}
export function forgetLink(slug) {
  store('local')?.removeItem(linkKey(slug))
}
export function rememberVisit(slug, token) {
  if (token) store('session')?.setItem(visitKey(slug), token)
}
export function savedVisit(slug) {
  return store('session')?.getItem(visitKey(slug)) || ''
}
export function forgetVisit(slug) {
  store('session')?.removeItem(visitKey(slug))
}

async function rpc(db, fn, args) {
  const { data, error } = await withTimeout(db.rpc(fn, args), RPC_TIMEOUT_MS, `${fn} took too long`)
  if (error) throw Object.assign(new Error('The portal could not be reached. Please try again.'), { code: error.code, details: error })
  return data
}

/** Raw answers ({ ok, reason, … }); the page shows reasons itself. */
export const getBranding = (db, slug, token) => rpc(db, 'portal_guest_branding', { p_slug: slug, p_token: token })
export const startSignIn = (db, slug, token) => rpc(db, 'portal_guest_start', { p_slug: slug, p_token: token })
export const verifyCode = (db, slug, token, code) => rpc(db, 'portal_guest_verify', { p_slug: slug, p_token: token, p_code: code })
export const getView = (db, visit) => rpc(db, 'portal_guest_view', { p_visit: visit })
export const signOut = (db, visit) => rpc(db, 'portal_guest_sign_out', { p_visit: visit })
export const decide = async (db, visit, signoffId, decision, comment) =>
  unwrap(await rpc(db, 'portal_guest_decide', { p_visit: visit, p_signoff: signoffId, p_decision: decision, p_comment: comment }))
export const openReport = (db, visit, reportId) => rpc(db, 'portal_guest_open_report', { p_visit: visit, p_report: reportId })

/** A 5-minute link to one file (portal-file Edge Function). */
export async function fileLink(db, visit, kind, id, download = false) {
  const { data, error } = await withTimeout(
    db.functions.invoke('portal-file', { body: { visit, kind, id, download } }),
    RPC_TIMEOUT_MS, 'The file took too long',
  )
  if (error || !data?.url) {
    let message = data?.error
    try {
      const body = await error?.context?.json?.()
      message = body?.error || message
    } catch { /* keep the plain message */ }
    throw Object.assign(new Error(message || 'The file could not be opened. Please try again.'), { code: data?.code })
  }
  return data.url
}

/** Keeps only digits, at most 6 (codes are typed or pasted with spaces). */
export function cleanCode(value) {
  return String(value || '').replace(/\D/g, '').slice(0, 6)
}
