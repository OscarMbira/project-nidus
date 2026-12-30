/**
 * v1367 — "Used on N projects · Dismissed N times" on a lesson's detail page (L8), with the projects the
 * reader can see. Renders nothing when the module is off or the lesson has never been suggested.
 */
import { useEffect, useState } from 'react'
import { Recycle } from 'lucide-react'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { useModuleAccess } from '@nidus/shared/hooks/useModuleAccess'
import { dismissReasonLabel, getLessonUsage } from '@nidus/shared/services/lessonsToRisksService'

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`

export default function LessonUsageLine({ lessonRef, className = '' }) {
  const { db } = useAppConfig()
  const { available } = useModuleAccess('lessons_to_risks')
  const [usage, setUsage] = useState(null)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    let cancelled = false
    if (!lessonRef || !available) return undefined
    getLessonUsage(db, lessonRef)
      .then((d) => { if (!cancelled) setUsage(d || null) })
      .catch(() => { if (!cancelled) setUsage(null) })
    return () => { cancelled = true }
  }, [db, lessonRef, available])

  if (!usage || (!usage.used_on && !usage.dismissed)) return null
  const projects = usage.projects || []

  return (
    <div className={`rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 p-3 text-sm text-gray-900 dark:text-gray-100 ${className}`}>
      <div className="flex flex-wrap items-center gap-2">
        <Recycle className="h-4 w-4 text-green-700 dark:text-green-300" aria-hidden="true" />
        <span>
          Used on {plural(Number(usage.used_on) || 0, 'project', 'projects')} · Dismissed {plural(Number(usage.dismissed) || 0, 'time', 'times')}
        </span>
        {projects.length > 0 && (
          <button type="button" className="text-blue-700 dark:text-blue-300 hover:underline" onClick={() => setOpen((v) => !v)}>
            {open ? 'Hide projects' : 'Show projects'}
          </button>
        )}
      </div>
      {open && (
        <ul className="mt-2 list-disc pl-5 space-y-0.5 text-gray-700 dark:text-gray-300">
          {projects.map((p) => (
            <li key={`${p.project_id}-${p.decision}`}>
              {p.project_name} — {p.decision === 'accepted' ? 'added as a risk' : `dismissed (${dismissReasonLabel(p.reason_code)})`}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
