/**
 * Signed-in Help centre paths (v1366). Public markdown guides stay at /documentation/...
 */

export function helpCentreBase(app = 'platform') {
  if (app === 'simulator') return '/simulator/help'
  if (app === 'planner') return '/app/help'
  return '/platform/help'
}

export function helpArticlePath(app, slug) {
  const key = encodeURIComponent(String(slug || '').trim())
  return `${helpCentreBase(app)}/articles/${key}`
}

export function helpFaqPath(app) {
  return `${helpCentreBase(app)}/faq`
}

export function helpContactPath(app, query) {
  const base = `${helpCentreBase(app)}/contact`
  const q = String(query || '').trim()
  return q ? `${base}?q=${encodeURIComponent(q)}` : base
}

export function helpHomePath(app) {
  if (app === 'simulator') return '/simulator'
  if (app === 'planner') return '/app'
  return '/platform/dashboard'
}
