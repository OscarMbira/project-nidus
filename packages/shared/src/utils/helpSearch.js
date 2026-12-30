/**
 * Help centre search (v1366 D7): expand synonyms, match title / excerpt / body / tags,
 * rank title hits above body hits. Pure; unit-tested.
 */

export const DEFAULT_HELP_SYNONYMS = [
  { term: "can't log in", expands_to: 'cannot sign in' },
  { term: 'cant log in', expands_to: 'cannot sign in' },
  { term: 'cannot log in', expands_to: 'cannot sign in' },
  { term: "can't sign in", expands_to: 'cannot sign in' },
  { term: 'login', expands_to: 'sign in' },
  { term: 'log in', expands_to: 'sign in' },
  { term: 'invite', expands_to: 'invitation member' },
  { term: 'greyed out', expands_to: 'module switched off' },
  { term: 'grayed out', expands_to: 'module switched off' },
  { term: 'module off', expands_to: 'module switched off' },
  { term: 'no access', expands_to: 'permission denied' },
  { term: 'forbidden', expands_to: 'permission denied' },
]

function normalise(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

export function expandHelpQuery(query, synonyms = DEFAULT_HELP_SYNONYMS) {
  const raw = normalise(query)
  if (!raw) return []
  const tokens = new Set(raw.split(/\s+/).filter(Boolean))
  const hay = ` ${raw} `
  for (const row of synonyms || []) {
    const term = normalise(row.term)
    const expands = normalise(row.expands_to)
    if (!term || !expands) continue
    if (hay.includes(` ${term} `) || raw === term) {
      expands.split(/\s+/).forEach((t) => tokens.add(t))
    }
  }
  return [...tokens]
}

function articleHaystack(article) {
  const tags = Array.isArray(article?.tags) ? article.tags.join(' ') : ''
  return {
    title: normalise(article?.title),
    excerpt: normalise(article?.excerpt),
    content: normalise(article?.content),
    tags: normalise(tags),
    slug: normalise(article?.slug),
  }
}

export function articleMatchesApp(article, app) {
  const tags = (article?.tags || []).map((t) => String(t).toLowerCase())
  if (!tags.length) return true
  const appTags = tags.filter((t) => t.startsWith('app:'))
  if (!appTags.length) return true
  return appTags.includes('app:all') || appTags.includes(`app:${app}`)
}

export function scoreHelpArticle(article, tokens) {
  if (!tokens.length) return 0
  const hay = articleHaystack(article)
  let score = 0
  for (const token of tokens) {
    if (!token) continue
    if (hay.title.includes(token) || hay.slug.includes(token)) score += 8
    else if (hay.tags.includes(token)) score += 5
    else if (hay.excerpt.includes(token)) score += 3
    else if (hay.content.includes(token)) score += 1
  }
  return score
}

/**
 * @param {object[]} articles published articles
 * @param {string} query
 * @param {{ app?: string, synonyms?: object[], limit?: number, kind?: string }} [opts]
 */
export function searchHelpCatalogue(articles, query, opts = {}) {
  const app = opts.app || 'platform'
  const tokens = expandHelpQuery(query, opts.synonyms || DEFAULT_HELP_SYNONYMS)
  const kind = opts.kind ? String(opts.kind).toLowerCase() : ''
  const limit = Number.isFinite(opts.limit) ? opts.limit : 20
  const pool = (articles || []).filter((article) => {
    if (!articleMatchesApp(article, app)) return false
    if (!kind) return true
    const tags = (article.tags || []).map((t) => String(t).toLowerCase())
    return tags.includes(`kind:${kind}`)
  })
  if (!tokens.length) {
    return pool
      .slice()
      .sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0) || String(a.title).localeCompare(String(b.title)))
      .slice(0, limit)
  }
  return pool
    .map((article) => ({ article, score: scoreHelpArticle(article, tokens) }))
    .filter((row) => row.score > 0)
    .sort((a, b) => b.score - a.score || String(a.article.title).localeCompare(String(b.article.title)))
    .slice(0, limit)
    .map((row) => row.article)
}
