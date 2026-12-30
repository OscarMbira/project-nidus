/**
 * v1368 — "Summarise with AI" (B9, B9a): a short realisation summary of the benefits on screen.
 * Calls the ai-benefits-summary function (AI gate, credits and audit, v1272) with figures only — names, values,
 * statuses and dates (summaryPayload); never notes, comments or people. Nothing is stored; the person can copy it.
 * Hidden when AI is off for the organisation / learner.
 */
import { useEffect, useState } from 'react'
import { Copy, Sparkles } from 'lucide-react'
import { platformDb } from '@nidus/supabase'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { AiBlockedError, callAiFunction, getAiStatus } from '@nidus/shared/services/askNidusService'
import { summaryPayload } from '@nidus/shared/services/benefitsAfterClosureService'
import { muted, panel } from './common.jsx'

export default function AiBenefitsSummary({ rows = [] }) {
  const { db, app } = useAppConfig()
  const [allowed, setAllowed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    let cancelled = false
    getAiStatus(platformDb).then((s) => { if (!cancelled) setAllowed(Boolean(s?.allowed)) }).catch(() => {})
    return () => { cancelled = true }
  }, [])

  if (!allowed) return null

  const run = async () => {
    setBusy(true)
    setError('')
    setCopied(false)
    try {
      const res = await callAiFunction(db, 'ai-benefits-summary', { app, benefits: summaryPayload(rows) })
      setText(res?.summary || '')
    } catch (e) {
      if (e instanceof AiBlockedError) setAllowed(false)
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const copy = async () => {
    try {
      await globalThis.navigator?.clipboard?.writeText(text)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={run}
        disabled={busy || rows.length === 0}
        title="Summarises how far the listed benefits are realised. Sends figures only, never notes or names of people. Uses AI credits."
        className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-purple-300 dark:border-purple-700 bg-white dark:bg-gray-800 text-purple-800 dark:text-purple-200 text-sm hover:bg-purple-50 dark:hover:bg-purple-900/30 disabled:opacity-50"
      >
        <Sparkles className="h-4 w-4" aria-hidden="true" />
        {busy ? 'Summarising…' : 'Summarise with AI (uses AI credits)'}
      </button>
      {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
      {text && (
        <div className={`${panel} p-3 text-sm text-gray-900 dark:text-gray-100`}>
          <div className="flex items-start justify-between gap-2">
            <p className="whitespace-pre-line">{text}</p>
            <button type="button" onClick={copy} className="shrink-0 inline-flex items-center gap-1 text-xs text-blue-700 dark:text-blue-300 hover:underline">
              <Copy className="h-3 w-3" aria-hidden="true" /> {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          <p className={`text-xs mt-2 ${muted}`}>Written by AI from the figures above. Not saved. Check it before you share it.</p>
        </div>
      )}
    </div>
  )
}
