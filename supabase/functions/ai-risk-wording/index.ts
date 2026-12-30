/**
 * ai-risk-wording — v1367 Lessons to Risks (L6): "Improve wording with AI" on the risk create page.
 * Body: { app?, title, cause?, event?, effect?, description? }
 *   →  { risk_title, cause, event, effect, statement }
 * The statement follows "There is a risk that … because …, resulting in …". Nothing is saved here: the
 * page fills the form and the person decides whether to keep it. Signed-in users only; quick model;
 * AI gate + audit + credits (startAiRun, v1272). Simulator calls use the learner's plan credits.
 */
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { errorResponse, json, preflight } from '../_shared/http.ts'
import { normaliseApp } from '../_shared/auth.ts'
import { startAiRun } from '../_shared/aiRun.ts'
import { responseText } from '../_shared/anthropic.ts'

const clip = (v: unknown, n: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n)

serve(async (req) => {
  const pre = preflight(req)
  if (pre) return pre
  try {
    const body = await req.json()
    const input = {
      title: clip(body.title, 300),
      cause: clip(body.cause, 2000),
      event: clip(body.event, 2000),
      effect: clip(body.effect, 2000),
      description: clip(body.description, 3000),
    }
    if (!input.title && !input.description && !input.event) return json(req, 400, { error: 'title or description required' })

    const run = await startAiRun(req, { app: normaliseApp(body.app), agent: 'risk_wording' })
    if (run.blocked) return json(req, 403, run.blocked)

    try {
      const msg = await run.call({
        tier: 'quick',
        max_tokens: 900,
        output_config: { effort: 'low' },
        system:
          'You rewrite a project risk drafted from a lesson learned on an earlier project. Keep the facts given; add none. ' +
          'Return JSON only, with keys risk_title (under 12 words), cause, event, effect (one or two sentences each) and ' +
          'statement, written as "There is a risk that <event> because <cause>, resulting in <effect>." ' +
          'Write about the new project in the future tense, not about the old project. Do not name people or organisations. ' +
          `Language: ${run.languageCode}.`,
        messages: [{ role: 'user', content: JSON.stringify(input) }],
      })
      const text = responseText(msg)
      const match = text.match(/\{[\s\S]*\}/)
      let out: Record<string, string> = {}
      try {
        out = match ? JSON.parse(match[0]) : {}
      } catch {
        out = {}
      }
      const result = {
        risk_title: clip(out.risk_title, 200),
        cause: clip(out.cause, 2000),
        event: clip(out.event, 2000),
        effect: clip(out.effect, 2000),
        statement: clip(out.statement, 2000),
      }
      if (!result.statement && !result.event) {
        await run.finish({ error: 'no usable wording', status: 'failed' })
        return json(req, 502, { error: 'The AI did not return usable wording. Please try again.' })
      }
      await run.finish({ answer: result.statement || result.event })
      return json(req, 200, result)
    } catch (err) {
      await run.finish({ error: String((err as Error)?.message || err), status: 'failed' })
      throw err
    }
  } catch (err) {
    return errorResponse(req, err)
  }
})
