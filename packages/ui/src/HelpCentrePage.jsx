/**
 * Signed-in Help centre (v1366). Search, categories, FAQ and contact. Article bodies come
 * from public.help_articles — this page does not own the copy (rule 25.1).
 */
import { useContext, useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft, BookOpen, Search } from 'lucide-react'
import AppConfigContext from '@nidus/shared/context/AppConfigContext'
import {
  listHelpCategories,
  listPublishedHelpArticles,
  recordHelpSearchMiss,
  searchPublishedHelpArticles,
} from '@nidus/shared/services/helpCentreService'
import { articleMatchesApp } from '@nidus/shared/utils/helpSearch'
import {
  helpArticlePath,
  helpCentreBase,
  helpContactPath,
  helpFaqPath,
  helpHomePath,
} from '@nidus/shared/constants/helpCentrePaths'
import { HELP_CENTRE_UNAVAILABLE } from '@nidus/shared/utils/documentationMessages'

const card = 'rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4'

export default function HelpCentrePage({ view = 'home' }) {
  const appConfig = useContext(AppConfigContext)
  const app = appConfig?.app || 'platform'
  const navigate = useNavigate()
  const location = useLocation()
  const [params] = useSearchParams()
  const [query, setQuery] = useState(params.get('q') || '')
  const [articles, setArticles] = useState([])
  const [categories, setCategories] = useState([])
  const [hits, setHits] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [searched, setSearched] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)

  const base = helpCentreBase(app)
  const faqOnly = view === 'faq' || location.pathname.endsWith('/faq')
  const contactOnly = view === 'contact' || location.pathname.endsWith('/contact')

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    Promise.all([listPublishedHelpArticles(), listHelpCategories()]).then(([articleResult, categoryResult]) => {
      if (cancelled) return
      if (!articleResult.success) setError(HELP_CENTRE_UNAVAILABLE)
      const visible = (articleResult.data || []).filter((row) => articleMatchesApp(row, app))
      setArticles(visible)
      setCategories(categoryResult.data || [])
      setLoading(false)
    })
    return () => { cancelled = true }
  }, [app, reloadKey])

  useEffect(() => {
    const q = query.trim()
    if (!q) {
      setHits([])
      setSearched(false)
      return undefined
    }
    let cancelled = false
    const timer = setTimeout(async () => {
      const result = await searchPublishedHelpArticles(q, { app, limit: 20, kind: faqOnly ? 'faq' : undefined })
      if (cancelled) return
      setHits(result.data || [])
      setSearched(true)
      if (result.success && (result.data || []).length === 0) {
        recordHelpSearchMiss(q, app)
      }
    }, 200)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [query, app, faqOnly])

  const grouped = useMemo(() => {
    const byCategory = new Map()
    const pool = faqOnly
      ? articles.filter((row) => (row.tags || []).includes('kind:faq'))
      : articles
    for (const article of pool) {
      const key = article.help_categories?.category_name || 'General'
      if (!byCategory.has(key)) byCategory.set(key, [])
      byCategory.get(key).push(article)
    }
    return [...byCategory.entries()]
  }, [articles, faqOnly])

  const goBack = () => {
    if (window.history.length > 1) navigate(-1)
    else navigate(helpHomePath(app))
  }

  if (contactOnly) {
    const lastQuery = params.get('q') || query
    return (
      <div className="w-full px-3 sm:px-4 lg:px-5 xl:px-6 py-6 max-w-3xl">
        <button type="button" onClick={goBack} className="text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white mb-4 flex items-center gap-2">
          <ArrowLeft className="h-4 w-4" />
          Back
        </button>
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Contact Support</h1>
        <p className="mt-2 text-gray-700 dark:text-gray-200">
          Search Help first. If the articles do not answer the question, send the same words to support.
        </p>
        {lastQuery ? (
          <p className={`${card} mt-4 text-gray-800 dark:text-gray-200`}>
            Last search: <span className="font-medium">{lastQuery}</span>
          </p>
        ) : null}
        <div className="mt-6 flex flex-wrap gap-3">
          <Link to={base} className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm">Back to Help</Link>
          <a href="/contact" className="px-4 py-2 rounded-lg border border-gray-300 dark:border-gray-600 text-sm text-gray-800 dark:text-gray-200">
            Open the contact page
          </a>
        </div>
      </div>
    )
  }

  return (
    <div className="w-full px-3 sm:px-4 lg:px-5 xl:px-6 py-6">
      <button type="button" onClick={goBack} className="text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white mb-4 flex items-center gap-2">
        <ArrowLeft className="h-4 w-4" />
        Back
      </button>
      <div className="flex items-start gap-3 mb-6">
        <BookOpen className="h-7 w-7 text-blue-600 dark:text-blue-400 mt-1" />
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">{faqOnly ? 'FAQ' : 'Help'}</h1>
          <p className="text-gray-700 dark:text-gray-200">Search a task, then open the article that matches the screen you are on.</p>
        </div>
      </div>

      <label className="block text-sm font-medium text-gray-700 dark:text-gray-200 mb-2" htmlFor="help-centre-search" data-help="exempt">
        Search Help
      </label>
      <div className="relative max-w-xl mb-6">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-500 dark:text-gray-400" />
        <input
          id="help-centre-search"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Try invite, cannot sign in, or baseline"
          className="w-full pl-9 pr-3 py-2 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100"
        />
      </div>

      <div className="flex flex-wrap gap-3 mb-6 text-sm">
        <Link to={base} className="text-blue-600 dark:text-blue-400 hover:underline">All articles</Link>
        <Link to={helpFaqPath(app)} className="text-blue-600 dark:text-blue-400 hover:underline">FAQ</Link>
        <Link to={helpContactPath(app, query)} className="text-blue-600 dark:text-blue-400 hover:underline">Contact Support</Link>
      </div>

      {loading ? (
        <p className="text-gray-600 dark:text-gray-300">Loading Help…</p>
      ) : error ? (
        <div className={card} role="alert">
          <p className="text-red-700 dark:text-red-300">{error}</p>
          <div className="mt-4 flex flex-wrap gap-3">
            <button type="button" onClick={() => setReloadKey((n) => n + 1)} className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-sm">
              Try again
            </button>
            <Link to={helpContactPath(app)} className="px-3 py-1.5 rounded-lg border border-gray-300 dark:border-gray-600 text-sm text-gray-800 dark:text-gray-200">
              Contact Support
            </Link>
          </div>
        </div>
      ) : query.trim() ? (
        <div className="space-y-3">
          {hits.length === 0 && searched ? (
            <div className={card}>
              <p className="text-gray-800 dark:text-gray-200">No articles match that search.</p>
              <Link to={helpContactPath(app, query)} className="inline-block mt-3 text-blue-600 dark:text-blue-400 hover:underline">
                Contact Support with this search
              </Link>
            </div>
          ) : hits.map((article) => (
            <Link key={article.id} to={helpArticlePath(app, article.slug)} className={`${card} block hover:border-blue-500`}>
              <h2 className="font-semibold text-gray-900 dark:text-white">{article.title}</h2>
              {article.excerpt && <p className="mt-1 text-sm text-gray-700 dark:text-gray-200">{article.excerpt}</p>}
            </Link>
          ))}
        </div>
      ) : (
        <div className="space-y-8">
          {categories.length > 0 && (
            <p className="text-sm text-gray-700 dark:text-gray-200">
              {categories.map((c) => c.category_name).join(' · ')}
            </p>
          )}
          {grouped.map(([name, rows]) => (
            <section key={name}>
              <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-3">{name}</h2>
              <div className="grid gap-3 md:grid-cols-2">
                {rows.map((article) => (
                  <Link key={article.id} to={helpArticlePath(app, article.slug)} className={`${card} hover:border-blue-500`}>
                    <h3 className="font-medium text-gray-900 dark:text-white">{article.title}</h3>
                    {article.excerpt && <p className="mt-1 text-sm text-gray-700 dark:text-gray-200">{article.excerpt}</p>}
                  </Link>
                ))}
              </div>
            </section>
          ))}
          {grouped.length === 0 && (
            <p className="text-gray-700 dark:text-gray-200">No published articles are available yet.</p>
          )}
        </div>
      )}
    </div>
  )
}
