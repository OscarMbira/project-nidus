/**
 * v1367 — "From lesson" line on a risk's detail page (L5): the lesson the risk was created from, shown with
 * only the allowed fields (title, summary, recommendations, source project; L9). Renders nothing when the
 * risk has no source lesson, the module is off or the reader may not see it.
 */
import { useEffect, useState } from 'react'
import { BookOpen } from 'lucide-react'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { useModuleAccess } from '@nidus/shared/hooks/useModuleAccess'
import { getRiskSource } from '@nidus/shared/services/lessonsToRisksService'

export default function RiskSourceLessonLine({ riskId, hasSource = true, className = '' }) {
  const { db } = useAppConfig()
  const { available } = useModuleAccess('lessons_to_risks')
  const [lesson, setLesson] = useState(null)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    let cancelled = false
    if (!riskId || !available || !hasSource) return undefined
    getRiskSource(db, riskId)
      .then((d) => { if (!cancelled) setLesson(d || null) })
      .catch(() => { if (!cancelled) setLesson(null) })
    return () => { cancelled = true }
  }, [db, riskId, available, hasSource])

  if (!lesson) return null

  return (
    <div className={`rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-900/20 p-3 text-sm text-gray-900 dark:text-gray-100 ${className}`}>
      <div className="flex flex-wrap items-center gap-2">
        <BookOpen className="h-4 w-4 text-blue-700 dark:text-blue-300" aria-hidden="true" />
        <span>
          From lesson <strong>{lesson.title}</strong>
          {lesson.source_project_name ? <> on <em>{lesson.source_project_name}</em></> : null}
          {' '}<span className="font-mono text-blue-600 dark:text-blue-400">{lesson.lesson_ref}</span>
        </span>
        {(lesson.summary || lesson.recommendations) && (
          <button type="button" className="text-blue-700 dark:text-blue-300 hover:underline" onClick={() => setOpen((v) => !v)}>
            {open ? 'Hide lesson' : 'Show lesson'}
          </button>
        )}
      </div>
      {open && (
        <div className="mt-2 space-y-1 text-gray-700 dark:text-gray-300">
          {lesson.summary && <p>{lesson.summary}</p>}
          {lesson.recommendations && <p><strong>Recommended:</strong> {lesson.recommendations}</p>}
        </div>
      )}
    </div>
  )
}
