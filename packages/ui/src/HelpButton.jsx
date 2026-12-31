/**
 * Floating Help button (v1366). Search uses the Help centre catalogue. Every link opens a
 * live signed-in route. Video tutorials stay off until real videos exist (D9).
 */
import { useContext, useState } from 'react'
import { HelpCircle, X, Search } from 'lucide-react'
import AppConfigContext from '@nidus/shared/context/AppConfigContext'
import { searchPublishedHelpArticles } from '@nidus/shared/services/helpCentreService'
import { helpArticlePath, helpCentreBase, helpContactPath, helpFaqPath } from '@nidus/shared/constants/helpCentrePaths'
import { HELP_SEARCH_UNAVAILABLE } from '@nidus/shared/utils/documentationMessages'

const openHelpInNewTab = (path) => {
  window.open(path, '_blank', 'noopener,noreferrer')
}

export default function HelpButton() {
  const appConfig = useContext(AppConfigContext)
  const app = appConfig?.app || 'platform'
  const [isOpen, setIsOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [articles, setArticles] = useState([])
  const [loading, setLoading] = useState(false)
  const [searchFailed, setSearchFailed] = useState(false)

  const closePanel = () => {
    setIsOpen(false)
    setSearchQuery('')
    setArticles([])
    setSearchFailed(false)
  }

  const handleSearch = async (query) => {
    setSearchQuery(query)
    setSearchFailed(false)
    if (!query) {
      setArticles([])
      return
    }
    setLoading(true)
    try {
      const result = await searchPublishedHelpArticles(query, { app, limit: 5 })
      if (!result.success) {
        setArticles([])
        setSearchFailed(true)
      } else {
        setArticles(result.data)
      }
    } catch {
      setArticles([])
      setSearchFailed(true)
    } finally {
      setLoading(false)
    }
  }

  const handleArticleClick = (slug) => {
    openHelpInNewTab(helpArticlePath(app, slug))
    closePanel()
  }

  const handleHelpLink = (path) => {
    openHelpInNewTab(path)
    closePanel()
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        className="fixed bottom-6 right-6 z-50 p-4 bg-blue-600 text-white rounded-full shadow-lg hover:bg-blue-700 transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
        aria-label="Open help"
      >
        <HelpCircle className="h-6 w-6" />
      </button>

      {isOpen && (
        <>
          <div className="fixed inset-0 bg-black bg-opacity-50 z-50" onClick={() => setIsOpen(false)} />
          <div className="fixed bottom-6 right-6 w-96 max-h-[80vh] bg-white dark:bg-gray-800 rounded-lg shadow-xl z-50 flex flex-col">
            <div className="flex items-center justify-between p-4 border-b border-gray-200 dark:border-gray-700">
              <h2 className="text-lg font-semibold text-gray-900 dark:text-white">Help</h2>
              <button type="button" onClick={() => setIsOpen(false)} className="p-1 hover:bg-gray-100 dark:hover:bg-gray-700 rounded" aria-label="Close help">
                <X className="h-5 w-5 text-gray-600 dark:text-gray-400" />
              </button>
            </div>
            <div className="p-4 border-b border-gray-200 dark:border-gray-700">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-gray-500 dark:text-gray-400" />
                <input
                  type="search"
                  placeholder="Search for help..."
                  value={searchQuery}
                  onChange={(e) => handleSearch(e.target.value)}
                  className="pl-9 pr-3 py-2 w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100"
                  data-help="exempt"
                />
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-4">
              {loading ? (
                <p className="text-center py-4 text-sm text-gray-600 dark:text-gray-400">Searching...</p>
              ) : articles.length > 0 ? (
                <div className="space-y-2">
                  {articles.map((article) => (
                    <button
                      key={article.id}
                      type="button"
                      onClick={() => handleArticleClick(article.slug)}
                      className="w-full p-3 text-left bg-gray-50 dark:bg-gray-700 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-600"
                    >
                      <h3 className="font-medium text-sm text-gray-900 dark:text-white mb-1">{article.title}</h3>
                      {article.excerpt && <p className="text-xs text-gray-700 dark:text-gray-200 line-clamp-2">{article.excerpt}</p>}
                    </button>
                  ))}
                </div>
              ) : searchQuery ? (
                <div className="text-center py-4 space-y-2">
                  <p className="text-sm text-gray-700 dark:text-gray-200">
                    {searchFailed ? HELP_SEARCH_UNAVAILABLE : 'No results found.'}
                  </p>
                  <button type="button" onClick={() => handleHelpLink(searchFailed ? helpCentreBase(app) : helpContactPath(app, searchQuery))} className="text-sm text-blue-600 dark:text-blue-400 hover:underline">
                    {searchFailed ? 'Open the Help centre' : 'Contact Support with this search'}
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  <button type="button" onClick={() => handleHelpLink(helpCentreBase(app))} className="w-full p-3 text-left bg-gray-50 dark:bg-gray-700 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-600">
                    <h3 className="font-medium text-sm text-gray-900 dark:text-white">Help centre</h3>
                    <p className="text-xs text-gray-700 dark:text-gray-200">Browse articles for this product</p>
                  </button>
                  <button type="button" onClick={() => handleHelpLink(helpFaqPath(app))} className="w-full p-3 text-left bg-gray-50 dark:bg-gray-700 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-600">
                    <h3 className="font-medium text-sm text-gray-900 dark:text-white">FAQ</h3>
                    <p className="text-xs text-gray-700 dark:text-gray-200">Frequently asked questions</p>
                  </button>
                  <button type="button" onClick={() => handleHelpLink(helpContactPath(app))} className="w-full p-3 text-left bg-gray-50 dark:bg-gray-700 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-600">
                    <h3 className="font-medium text-sm text-gray-900 dark:text-white">Contact Support</h3>
                    <p className="text-xs text-gray-700 dark:text-gray-200">Use this after search</p>
                  </button>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </>
  )
}
