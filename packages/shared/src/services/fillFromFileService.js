/**
 * v1361 — AI Fill-from-file (optional). Falls back to local heuristics when AI is unavailable.
 */
import { platformDb } from '@nidus/supabase'
import { proposeFieldsFromFile } from '../bulkImport/fillFromFile.js'
import { dictionaryFromColumns } from '../utils/importMapping.js'

/**
 * @param {object} opts
 * @param {File} opts.file
 * @param {object[]} opts.documentFields
 * @param {import('@supabase/supabase-js').SupabaseClient} [opts.db]
 * @param {boolean} [opts.useAi=true]
 */
export async function extractFieldsFromFile({ file, documentFields = [], db = platformDb, useAi = true } = {}) {
  const local = await proposeFieldsFromFile(file, documentFields)
  if (!useAi) return { ...local, source: 'local' }

  try {
    const dict = dictionaryFromColumns(documentFields)
    const text = local.sourceText || Object.entries(local.proposed || {})
      .map(([k, v]) => `${k}:\n${v}`)
      .join('\n\n')
    const { data, error } = await db.functions.invoke('document-field-extract', {
      body: {
        text: String(text || '').slice(0, 60000),
        fields: dict.map((d) => ({
          key: d.key,
          label: d.label,
          required: d.required,
          description: d.description,
        })),
        filename: file?.name,
      },
    })
    if (error) return { ...local, source: 'local', aiError: error.message }
    const proposed = data?.proposed && typeof data.proposed === 'object' ? data.proposed : null
    if (!proposed || !Object.keys(proposed).length) return { ...local, source: 'local', aiError: data?.error }
    return {
      proposed,
      notes: data.notes || {},
      confidence: data.confidence || 'medium',
      source: 'ai',
      sourceText: local.sourceText,
    }
  } catch (err) {
    return { ...local, source: 'local', aiError: err?.message || String(err) }
  }
}
