/**
 * v1367 — one-time notice after a project is created (L4): "N lessons from similar projects could become risks".
 * The server decides (module on, organisation setting on, the reader can act, not shown before, at least one
 * suggestion) and records that it was shown, so it appears once per project on any device.
 */
import { useEffect, useState } from 'react'
import { Lightbulb, X } from 'lucide-react'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { useModuleAccess } from '@nidus/shared/hooks/useModuleAccess'
import { checkPrompt } from '@nidus/shared/services/lessonsToRisksService'

export default function LessonsPromptNotice({ projectRef, onOpen, className = '' }) {
  const { db } = useAppConfig()
  const { available } = useModuleAccess('lessons_to_risks')
  const [prompt, setPrompt] = useState(null)

  useEffect(() => {
    let cancelled = false
    if (!projectRef || !available) return undefined
    checkPrompt(db, projectRef).then((p) => { if (!cancelled && p?.show) setPrompt(p) })
    return () => { cancelled = true }
  }, [db, projectRef, available])

  if (!prompt) return null
  const n = Number(prompt.count) || 0

  return (
    <div role="status" className={`flex items-start gap-3 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/30 p-3 text-sm text-amber-900 dark:text-amber-100 ${className}`}>
      <Lightbulb className="h-5 w-5 mt-0.5 shrink-0" aria-hidden="true" />
      <div className="flex-1">
        <p className="font-medium">
          {n === 1 ? '1 lesson from a similar project' : `${n} lessons from similar projects`} could become risks on this project.
        </p>
        <button type="button" className="mt-1 text-blue-700 dark:text-blue-300 hover:underline" onClick={() => { onOpen?.(prompt); setPrompt(null) }}>
          Review them in the risk register
        </button>
      </div>
      <button type="button" aria-label="Close" title="Close" className="text-amber-900 dark:text-amber-100 hover:opacity-70" onClick={() => setPrompt(null)}>
        <X className="h-4 w-4" />
      </button>
    </div>
  )
}
