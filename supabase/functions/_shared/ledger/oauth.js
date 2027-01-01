/* global URL */
/**
 * v1374 — signing in to Xero and Sage Business Cloud Accounting (plan decision 3) with OAuth 2.0 authorisation
 * code + refresh tokens. Client ids and secrets are Edge Function secrets:
 *   XERO_CLIENT_ID, XERO_CLIENT_SECRET, optional XERO_SCOPES (space-separated, overrides the default)
 *   SAGE_CLIENT_ID, SAGE_CLIENT_SECRET
 *   LEDGER_REDIRECT_URL — the Platform page that receives the code: <platform site>/platform/billing/accounting/connected
 */
import { request } from './http.js'

export const PROVIDERS = {
  xero: {
    authorizeUrl: 'https://login.xero.com/identity/connect/authorize',
    tokenUrl: 'https://identity.xero.com/connect/token',
    idEnv: 'XERO_CLIENT_ID',
    secretEnv: 'XERO_CLIENT_SECRET',
    scopesEnv: 'XERO_SCOPES',
    scopes: 'openid profile email offline_access accounting.transactions accounting.contacts accounting.settings.read accounting.reports.read',
  },
  sage_bca: {
    authorizeUrl: 'https://www.sageone.com/oauth2/auth/central?filter=apiv3.1',
    tokenUrl: 'https://oauth.accounting.sage.com/token',
    idEnv: 'SAGE_CLIENT_ID',
    secretEnv: 'SAGE_CLIENT_SECRET',
    scopesEnv: null,
    scopes: 'full_access',
  },
}

export function providerConfig(provider, env) {
  const p = PROVIDERS[provider]
  if (!p) throw new Error(`Unknown ledger provider ${provider}`)
  const clientId = env(p.idEnv)
  const clientSecret = env(p.secretEnv)
  if (!clientId || !clientSecret) throw new Error(`${p.idEnv} / ${p.secretEnv} are not set`)
  return { ...p, clientId, clientSecret, scopes: (p.scopesEnv && env(p.scopesEnv)) || p.scopes }
}

export function authorizeUrl(provider, env, state) {
  const cfg = providerConfig(provider, env)
  const redirect = env('LEDGER_REDIRECT_URL')
  if (!redirect) throw new Error('LEDGER_REDIRECT_URL is not set')
  const url = new URL(cfg.authorizeUrl)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('client_id', cfg.clientId)
  url.searchParams.set('redirect_uri', redirect)
  url.searchParams.set('scope', cfg.scopes)
  url.searchParams.set('state', state)
  return url.toString()
}

const tokensFrom = (data, now) => ({
  access_token: data.access_token,
  refresh_token: data.refresh_token,
  expires_at: new Date(now() + Math.max(60, Number(data.expires_in) || 1800) * 1000).toISOString(),
})

export async function exchangeCode(provider, env, code, fetchFn, now = () => Date.now()) {
  const cfg = providerConfig(provider, env)
  const data = await request(fetchFn, cfg.tokenUrl, {
    method: 'POST',
    form: { grant_type: 'authorization_code', code, redirect_uri: env('LEDGER_REDIRECT_URL') || '',
            client_id: cfg.clientId, client_secret: cfg.clientSecret },
  })
  return tokensFrom(data, now)
}

export async function refreshTokens(provider, env, refreshToken, fetchFn, now = () => Date.now()) {
  const cfg = providerConfig(provider, env)
  const data = await request(fetchFn, cfg.tokenUrl, {
    method: 'POST',
    form: { grant_type: 'refresh_token', refresh_token: refreshToken, client_id: cfg.clientId, client_secret: cfg.clientSecret },
  })
  const next = tokensFrom(data, now)
  // Sage and Xero rotate refresh tokens; keep the old one only if none came back.
  if (!next.refresh_token) next.refresh_token = refreshToken
  return next
}
