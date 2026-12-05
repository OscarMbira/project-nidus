/**
 * v1361 — AI extract of structured PM document fields from narrative text.
 * Falls back gracefully; client also has local heuristics.
 */
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    const body = await req.json()
    const text = String(body?.text || '')
    const fields = Array.isArray(body?.fields) ? body.fields : []
    if (!text.trim() || !fields.length) {
      return new Response(JSON.stringify({ error: 'text and fields are required', proposed: {} }), {
        headers: { ...cors, 'Content-Type': 'application/json' },
        status: 400,
      })
    }

    const apiKey = Deno.env.get('OPENAI_API_KEY') || Deno.env.get('AI_API_KEY')
    if (!apiKey) {
      return new Response(JSON.stringify({ error: 'AI key not configured', proposed: {} }), {
        headers: { ...cors, 'Content-Type': 'application/json' },
        status: 200,
      })
    }

    const fieldList = fields.map((f: { key: string; label?: string; description?: string }) =>
      `- ${f.key} (${f.label || f.key})${f.description ? `: ${f.description}` : ''}`
    ).join('\n')

    const prompt = `Extract values for these project document fields from the source text.
Return ONLY valid JSON: { "proposed": { "<field_key>": "<string value>" }, "notes": { "<field_key>": "<short note>" }, "confidence": "high"|"medium"|"low" }.
Use empty string for unknown fields. Do not invent organisation or person names that are not in the text.

Fields:
${fieldList}

Source text:
${text.slice(0, 50000)}`

    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: Deno.env.get('AI_MODEL') || 'gpt-4o-mini',
        temperature: 0.1,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: 'You extract structured PM document fields. Reply with JSON only.' },
          { role: 'user', content: prompt },
        ],
      }),
    })
    if (!res.ok) {
      const errText = await res.text()
      return new Response(JSON.stringify({ error: errText.slice(0, 500), proposed: {} }), {
        headers: { ...cors, 'Content-Type': 'application/json' },
        status: 200,
      })
    }
    const json = await res.json()
    const content = json?.choices?.[0]?.message?.content || '{}'
    let parsed: Record<string, unknown> = {}
    try {
      parsed = JSON.parse(content)
    } catch {
      parsed = { proposed: {}, error: 'Model returned non-JSON' }
    }
    return new Response(JSON.stringify(parsed), {
      headers: { ...cors, 'Content-Type': 'application/json' },
    })
  } catch (err) {
    return new Response(JSON.stringify({ error: String(err), proposed: {} }), {
      headers: { ...cors, 'Content-Type': 'application/json' },
      status: 500,
    })
  }
})
