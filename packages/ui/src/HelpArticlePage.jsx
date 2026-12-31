/**
 * Help article page (v1345 PD4, v1366 votes). Routed under each app's Help centre.
 * Article text is shown as plain text (paragraphs and "- " bullets), never as HTML (G-D12).
 */
import { useContext, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import AppConfigContext from '@nidus/shared/context/AppConfigContext'
import { getPublishedHelpArticle } from '@nidus/shared/services/helpArticleReaderService'
import { submitHelpArticleVote } from '@nidus/shared/services/helpCentreService'
import { parseFieldHelpText } from '@nidus/shared/utils/fieldHelp'
import { helpCentreBase, helpContactPath, helpHomePath } from '@nidus/shared/constants/helpCentrePaths'
import { HELP_ARTICLE_UNAVAILABLE } from '@nidus/shared/utils/documentationMessages'

export default function HelpArticlePage() {
  const { slug } = useParams()
  const navigate = useNavigate()
  const appConfig = useContext(AppConfigContext)
  const app = appConfig?.app || 'platform'
  const [state, setState] = useState({ slug: null, article: null, error: null })
  const [vote, setVote] = useState(null)
  const [voteError, setVoteError] = useState(null)

  useEffect(() => {
    let cancelled = false
    getPublishedHelpArticle(slug).then((result) => {
      if (!cancelled) setState({ slug, article: result.success ? result.data : null, error: result.success ? null : result.error })
    })
    return () => { cancelled = true }
  }, [slug])

  const goBack = () => {
    if (window.history.length > 1) navigate(-1)
    else navigate(helpHomePath(app))
  }

  const sendVote = async (helpful) => {
    setVoteError(null)
    const result = await submitHelpArticleVote(state.article.id, helpful)
    if (result.success) setVote(helpful ? 'yes' : 'no')
    else setVoteError(result.error)
  }

  const loading = state.slug !== slug
  const blocks = state.article ? parseFieldHelpText(state.article.content) : []

  return (
    <div className="w-full px-3 sm:px-4 lg:px-5 xl:px-6 py-6 max-w-3xl">
      <button
        type="button"
        onClick={goBack}
        className="text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white mb-4 flex items-center gap-2"
      >
        <ArrowLeft className="h-4 w-4" />
        Back
      </button>
      {loading ? (
        <p className="py-12 text-center text-gray-500 dark:text-gray-400">Loading…</p>
      ) : !state.article ? (
        <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-6">
          <h1 className="text-xl font-semibold text-gray-900 dark:text-white">
            {state.error === 'Article not found' ? 'Article not found' : 'Help article unavailable'}
          </h1>
          <p className="mt-2 text-gray-700 dark:text-gray-200">
            {state.error === 'Article not found'
              ? 'This help article does not exist or is no longer published.'
              : HELP_ARTICLE_UNAVAILABLE}
          </p>
          <Link to={helpCentreBase(app)} className="inline-block mt-4 text-blue-600 dark:text-blue-400 hover:underline">Back to Help</Link>
        </div>
      ) : (
        <article className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-6 space-y-4">
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">{state.article.title}</h1>
          {state.article.excerpt && <p className="text-gray-700 dark:text-gray-200">{state.article.excerpt}</p>}
          <div className="space-y-3 text-gray-800 dark:text-gray-200">
            {blocks.map((block, i) => (block.type === 'ul'
              ? <ul key={i} className="list-disc pl-6 space-y-1">{block.items.map((item, j) => <li key={j}>{item}</li>)}</ul>
              : <p key={i}>{block.text}</p>))}
          </div>
          <div className="pt-4 border-t border-gray-200 dark:border-gray-700">
            <p className="text-sm text-gray-700 dark:text-gray-200 mb-2">Was this helpful?</p>
            {vote ? (
              <p className="text-sm text-gray-700 dark:text-gray-200">Thank you. Your answer helps improve Help.</p>
            ) : (
              <div className="flex gap-2">
                <button type="button" onClick={() => sendVote(true)} className="px-3 py-1.5 rounded-lg border border-gray-300 dark:border-gray-600 text-sm text-gray-800 dark:text-gray-200">Yes</button>
                <button type="button" onClick={() => sendVote(false)} className="px-3 py-1.5 rounded-lg border border-gray-300 dark:border-gray-600 text-sm text-gray-800 dark:text-gray-200">No</button>
              </div>
            )}
            {voteError && <p className="mt-2 text-sm text-red-600 dark:text-red-400">{voteError}</p>}
            {vote === 'no' && (
              <Link to={helpContactPath(app, state.article.title)} className="inline-block mt-3 text-sm text-blue-600 dark:text-blue-400 hover:underline">
                Contact Support
              </Link>
            )}
          </div>
        </article>
      )}
    </div>
  )
}
