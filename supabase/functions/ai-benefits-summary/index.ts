/**
 * ai-benefits-summary — v1368 Benefits after closure (B9): "Summarise with AI" on the PMO's Benefits After
 * Closure page. Body: { app?, benefits: [{ benefit, project, unit, baseline, target, current, realised,
 * status, due_state, next_due, review_by, last_measured }] }  →  { summary }
 * The page sends figures only (no owner names, no notes); at most 60 benefits. Nothing is saved here.
 * Signed-in users only; quick model; AI gate + audit + credits (startAiRun, v1272). Simulator calls use the
 * learner's plan credits.
 */
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { errorResponse, json, preflight } from '../_shared/http.ts'
import { normaliseApp } from '../_shared/auth.ts'
import { startAiRun } from '../_shared/aiRun.ts'
import { responseText } from '../_shared/anthropic.ts'

const clip = (v: unknown, n: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n)
const num = (v: unknown) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))
const day = (v: unknown) => (/^\d{4}-\d{2}-\d{2}/.test(String(v ?? '')) ? String(v).slice(0, 10) : null)

serve(async (req) => {
  const pre = preflight(req)
  if (pre) return pre
  try {
    const body = await req.json()
    const rows = Array.isArray(body.benefits) ? body.benefits.slice(0, 60) : []
    const benefits = rows.map((r: Record<string, unknown>) => ({
      benefit: clip(r.benefit, 200),
      project: clip(r.project, 200),
      unit: clip(r.unit, 50) || null,
      baseline: num(r.baseline),
      target: num(r.target),
      current: num(r.current),
      realised: num(r.realised),
      status: clip(r.status, 40),
      due_state: clip(r.due_state, 40),
      next_due: day(r.next_due),
      review_by: day(r.review_by),
      last_measured: day(r.last_measured),
    }))
    if (!benefits.length) return json(req, 400, { error: 'benefits required' })

    const run = await startAiRun(req, { app: normaliseApp(body.app), agent: 'benefits_summary' })
    if (run.blocked) return json(req, 403, run.blocked)

    try {
      const msg = await run.call({
        tier: 'quick',
        max_tokens: 900,
        output_config: { effort: 'low' },
        system:
          'You summarise how well the benefits of closed projects are being realised, for a PMO lead. ' +
          'Use only the figures given; do not invent numbers, causes or people. ' +
          'Write plain text, at most 8 short lines: first one line on the overall picture (how many on track, ' +
          'overdue, awaiting review, realised), then up to 5 lines starting with "- " naming the benefits that most ' +
          'need attention and why (overdue measurement, far from target, review date passed), then one line with a ' +
          'suggested next step. Compare current with baseline and target where both are given. ' +
          `Language: ${run.languageCode}.`,
        messages: [{ role: 'user', content: JSON.stringify({ today: new Date().toISOString().slice(0, 10), benefits }) }],
      })
      const summary = responseText(msg).trim().slice(0, 4000)
      if (!summary) {
        await run.finish({ error: 'no usable summary', status: 'failed' })
        return json(req, 502, { error: 'The AI did not return a summary. Please try again.' })
      }
      await run.finish({ answer: summary })
      return json(req, 200, { summary })
    } catch (err) {
      await run.finish({ error: String((err as Error)?.message || err), status: 'failed' })
      throw err
    }
  } catch (err) {
    return errorResponse(req, err)
  }
})
