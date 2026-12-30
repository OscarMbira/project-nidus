/**
 * v1367 — "Improve wording with AI" on the risk create page when it was filled from a lesson (L6).
 * Calls the ai-risk-wording function (organisation / learner AI credits, AI gate and audit, v1272) and hands
 * the result to onResult; nothing is saved until the person saves the risk. Hidden when AI is off.
 */
import { useEffect, useState } from 'react'
import { Sparkles } from 'lucide-react'
import { platformDb } from '@nidus/supabase'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { AiBlockedError, callAiFunction, getAiStatus } from '@nidus/shared/services/askNidusService'

export default function ImproveWordingButton({ values, onResult, onError, className = '' }) {
  const { db, app } = useAppConfig()
  const [allowed, setAllowed] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    getAiStatus(platformDb).then((s) => { if (!cancelled) setAllowed(Boolean(s?.allowed)) }).catch(() => {})
    return () => { cancelled = true }
  }, [])

  if (!allowed) return null

  const run = async () => {
    setBusy(true)
    try {
      const res = await callAiFunction(db, 'ai-risk-wording', {
        app,
        title: values?.risk_title,
        cause: values?.cause_description,
        event: values?.event_description,
        effect: values?.effect_description,
        description: values?.risk_description,
      })
      onResult?.(res)
    } catch (e) {
      if (e instanceof AiBlockedError) setAllowed(false)
      onError?.(e.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <button
      type="button"
      onClick={run}
      disabled={busy}
      title="Rewrites the risk as: There is a risk that … because …, resulting in …. Uses AI credits."
      className={`inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-purple-300 dark:border-purple-700 bg-white dark:bg-gray-800 text-purple-800 dark:text-purple-200 text-sm hover:bg-purple-50 dark:hover:bg-purple-900/30 disabled:opacity-50 ${className}`}
    >
      <Sparkles className="h-4 w-4" aria-hidden="true" />
      {busy ? 'Improving…' : 'Improve wording with AI (uses AI credits)'}
    </button>
  )
}
