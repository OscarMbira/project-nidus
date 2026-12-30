/**
 * Page-level help (v1366 D8). The article slug comes from public.help_page_guides.
 */
import { useContext, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { CircleHelp } from 'lucide-react'
import AppConfigContext from '@nidus/shared/context/AppConfigContext'
import { getHelpPageGuide } from '@nidus/shared/services/helpCentreService'
import { helpArticlePath } from '@nidus/shared/constants/helpCentrePaths'

export default function PageHelpLink({ screenKey }) {
  const appConfig = useContext(AppConfigContext)
  const app = appConfig?.app || 'platform'
  const [guide, setGuide] = useState(null)

  useEffect(() => {
    let cancelled = false
    getHelpPageGuide(screenKey).then((result) => {
      if (!cancelled) setGuide(result.data)
    })
    return () => { cancelled = true }
  }, [screenKey])

  if (!guide?.article_slug) return null

  return (
    <Link
      to={helpArticlePath(app, guide.article_slug)}
      className="inline-flex items-center gap-1.5 text-sm text-blue-600 dark:text-blue-400 hover:underline mb-4"
    >
      <CircleHelp className="h-4 w-4" />
      {guide.label || 'How to use this page'}
    </Link>
  )
}
