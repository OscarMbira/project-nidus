/* global URL */
/**
 * v1375 — signing in to Jira Cloud (PRD T7) with Atlassian OAuth 2.0 (3LO): authorisation code + rotating refresh
 * tokens. Edge Function secrets:
 *   TRACKER_JIRA_CLIENT_ID, TRACKER_JIRA_CLIENT_SECRET, optional TRACKER_JIRA_SCOPES (space-separated override)
 *   TRACKER_REDIRECT_URL — the Platform page that receives the code:
 *     <platform site>/platform/organisation/integrations/tracker-sync/connected
 *   TRACKER_REDIRECT_URL_PLANNER (optional) — the same page in Project Planner:
 *     <planner site>/app/settings/integrations/tracker-sync/connected (falls back to TRACKER_REDIRECT_URL)
 * Azure DevOps uses a personal access token instead (no sign-in here).
 */
import { request } from './http.js'

export const JIRA = {
  authorizeUrl: 'https://auth.atlassian.com/authorize',
  tokenUrl: 'https://auth.atlassian.com/oauth/token',
  resourcesUrl: 'https://api.atlassian.com/oauth/token/accessible-resources',
  scopes: 'read:jira-work write:jira-work manage:jira-webhook read:jira-user offline_access',
}

export function jiraConfig(env, app = 'platform') {
  const clientId = env('TRACKER_JIRA_CLIENT_ID')
  const clientSecret = env('TRACKER_JIRA_CLIENT_SECRET')
  if (!clientId || !clientSecret) throw new Error('TRACKER_JIRA_CLIENT_ID / TRACKER_JIRA_CLIENT_SECRET are not set')
  const redirect = (app === 'planner' && env('TRACKER_REDIRECT_URL_PLANNER')) || env('TRACKER_REDIRECT_URL')
  if (!redirect) throw new Error('TRACKER_REDIRECT_URL is not set')
  return { clientId, clientSecret, redirect, scopes: env('TRACKER_JIRA_SCOPES') || JIRA.scopes }
}

export function authorizeUrl(env, state, app = 'platform') {
  const cfg = jiraConfig(env, app)
  const url = new URL(JIRA.authorizeUrl)
  url.searchParams.set('audience', 'api.atlassian.com')
  url.searchParams.set('client_id', cfg.clientId)
  url.searchParams.set('scope', cfg.scopes)
  url.searchParams.set('redirect_uri', cfg.redirect)
  url.searchParams.set('state', state)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('prompt', 'consent')
  return url.toString()
}

const tokensFrom = (data, now) => ({
  access_token: data.access_token,
  refresh_token: data.refresh_token,
  expires_at: new Date(now() + Math.max(60, Number(data.expires_in) || 3600) * 1000).toISOString(),
})

export async function exchangeCode(env, code, fetchFn, now = () => Date.now(), app = 'platform') {
  const cfg = jiraConfig(env, app)
  const data = await request(fetchFn, JIRA.tokenUrl, {
    method: 'POST',
    json: { grant_type: 'authorization_code', client_id: cfg.clientId, client_secret: cfg.clientSecret, code, redirect_uri: cfg.redirect },
  })
  return tokensFrom(data, now)
}

export async function refreshTokens(env, refreshToken, fetchFn, now = () => Date.now()) {
  const cfg = jiraConfig(env)
  const data = await request(fetchFn, JIRA.tokenUrl, {
    method: 'POST',
    json: { grant_type: 'refresh_token', client_id: cfg.clientId, client_secret: cfg.clientSecret, refresh_token: refreshToken },
  })
  const next = tokensFrom(data, now)
  // Atlassian rotates refresh tokens; keep the old one only if none came back.
  if (!next.refresh_token) next.refresh_token = refreshToken
  return next
}

/** The Jira sites this sign-in can reach. */
export async function accessibleSites(token, fetchFn) {
  const list = await request(fetchFn, JIRA.resourcesUrl, { token })
  return (Array.isArray(list) ? list : [])
    .filter((r) => (r.scopes || []).some((s) => String(s).includes('jira')))
    .map((r) => ({ site_id: r.id, site_name: r.name, site_url: r.url }))
}
