/**
 * v1361 D11 — Shared Fill-from-file extract helpers (Word/PDF/Excel/text → proposed field map).
 * AI propose goes through fillFromFileService (edge); heuristics here cover offline/demo mapping.
 */
import { autoMatch, dictionaryFromColumns, parseCsvText, readTabularFile } from '../utils/importMapping.js'

const FIELD_HINTS = [
  [/objective/i, 'project_objectives', 'objectives'],
  [/outcome/i, 'desired_outcomes'],
  [/scope\s*exclusion|out\s*of\s*scope/i, 'scope_exclusions'],
  [/\bscope\b/i, 'project_scope', 'scope'],
  [/constraint/i, 'constraints'],
  [/assumption/i, 'assumptions'],
  [/background|context/i, 'background'],
  [/executive\s*summary|summary/i, 'executive_summary', 'outline_business_case_summary'],
  [/benefit/i, 'expected_benefits'],
  [/cost/i, 'costs'],
  [/risk/i, 'risks'],
  [/timescale|timeline|schedule/i, 'timescales'],
  [/purpose|rationale|why\b/i, 'purpose', 'reasons'],
  [/authority|authori[sz]ation/i, 'authority'],
  [/option/i, 'options', 'business_option_selected'],
  [/title|name/i, 'title'],
]

/** Split narrative into heading → body sections. */
export function sectionizeNarrative(text = '') {
  const lines = String(text).replace(/\r\n/g, '\n').split('\n')
  const sections = []
  let current = { heading: 'Document', body: [] }
  for (const line of lines) {
    const trimmed = line.trim()
    const isHeading =
      (trimmed.length > 0 && trimmed.length < 80 && /:$/.test(trimmed)) ||
      (/^#{1,3}\s+/.test(trimmed)) ||
      (/^[A-Z][A-Z0-9 \-/]{3,60}$/.test(trimmed) && trimmed === trimmed.toUpperCase())
    if (isHeading && current.body.length > 0) {
      sections.push({ heading: current.heading, body: current.body.join('\n').trim() })
      current = { heading: trimmed.replace(/^#+\s*/, '').replace(/:$/, ''), body: [] }
    } else if (isHeading) {
      current.heading = trimmed.replace(/^#+\s*/, '').replace(/:$/, '')
    } else {
      current.body.push(line)
    }
  }
  if (current.body.length || sections.length === 0) {
    sections.push({ heading: current.heading, body: current.body.join('\n').trim() })
  }
  return sections.filter((s) => s.body)
}

/** Heuristic map from narrative sections onto document field keys. */
export function proposeFieldsFromNarrative(text, documentFields = []) {
  const dict = dictionaryFromColumns(documentFields)
  const keys = new Set(dict.map((d) => d.key))
  const proposed = {}
  const notes = {}
  for (const section of sectionizeNarrative(text)) {
    let target = null
    for (const [re, ...candidates] of FIELD_HINTS) {
      if (!re.test(section.heading)) continue
      target = candidates.find((k) => keys.has(k)) || null
      if (target) break
    }
    if (!target) {
      const mapping = autoMatch([section.heading], dict)
      target = mapping[section.heading]
    }
    if (target && !proposed[target]) {
      proposed[target] = section.body
      notes[target] = `From section “${section.heading}”`
    }
  }
  // If nothing matched, put full text into the first long-text required/optional field
  if (!Object.keys(proposed).length && text.trim()) {
    const long = dict.find((d) => /objective|summary|purpose|description|background/i.test(d.key)) || dict[0]
    if (long) {
      proposed[long.key] = text.trim().slice(0, 20000)
      notes[long.key] = 'Full document text (no clear section headings)'
    }
  }
  return { proposed, notes, confidence: Object.keys(proposed).length ? 'medium' : 'low' }
}

/** Extract plain text from uploaded file (browser). */
export async function extractTextFromFile(file) {
  const name = String(file?.name || '').toLowerCase()
  if (name.endsWith('.txt') || name.endsWith('.md') || name.endsWith('.csv')) {
    return file.text()
  }
  if (name.endsWith('.json')) {
    const raw = await file.text()
    try {
      return JSON.stringify(JSON.parse(raw), null, 2)
    } catch {
      return raw
    }
  }
  if (name.endsWith('.xlsx') || name.endsWith('.xls')) {
    const { headers, rows } = await readTabularFile(file)
    if (headers.length <= 2 && rows.length <= 30) {
      // Likely label/value sheet
      return rows.map((r) => headers.map((h) => `${h}: ${r[h] ?? ''}`).join('\n')).join('\n\n')
    }
    return rows.map((r) => headers.map((h) => String(r[h] ?? '')).join('\t')).join('\n')
  }
  if (name.endsWith('.docx')) {
    // Best-effort: read document.xml from the docx zip (no mammoth dependency).
    return extractDocxViaZip(await file.arrayBuffer())
  }
  if (name.endsWith('.pdf')) {
    throw new Error('PDF text extract needs the AI Fill-from-file path (or paste text). Upload anyway to attach the original after confirm.')
  }
  if (name.endsWith('.doc')) {
    throw new Error('Legacy .doc is not supported — save as .docx, .pdf, or .xlsx.')
  }
  // Unknown: try UTF-8 text
  return file.text()
}

async function extractDocxViaZip(arrayBuffer) {
  try {
    const JSZip = (await import('jszip')).default
    const zip = await JSZip.loadAsync(arrayBuffer)
    const xml = await zip.file('word/document.xml')?.async('string')
    if (!xml) return ''
    return xml
      .replace(/<w:p[^>]*>/g, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  } catch {
    return ''
  }
}

/**
 * Build a single-record proposal from a tabular file (one data row or label/value pairs).
 */
export async function proposeFieldsFromTabular(file, documentFields = []) {
  const { headers, rows } = await readTabularFile(file)
  const dict = dictionaryFromColumns(documentFields)
  if (rows.length === 1) {
    const mapping = autoMatch(headers, dict)
    const proposed = {}
    const notes = {}
    for (const [source, key] of Object.entries(mapping)) {
      if (!key) continue
      proposed[key] = rows[0][source]
      notes[key] = `Column “${source}”`
    }
    return { proposed, notes, confidence: 'high' }
  }
  // Two-column label/value
  if (headers.length >= 2) {
    const proposed = {}
    const notes = {}
    const labelHeader = headers[0]
    const valueHeader = headers[1]
    const labels = rows.map((r) => r[labelHeader])
    const mapping = autoMatch(labels, dict)
    rows.forEach((r) => {
      const key = mapping[r[labelHeader]]
      if (key) {
        proposed[key] = r[valueHeader]
        notes[key] = `Row label “${r[labelHeader]}”`
      }
    })
    if (Object.keys(proposed).length) return { proposed, notes, confidence: 'medium' }
  }
  const text = rows.map((r) => headers.map((h) => `${h}: ${r[h]}`).join('\n')).join('\n\n')
  return proposeFieldsFromNarrative(text, documentFields)
}

export async function proposeFieldsFromFile(file, documentFields = []) {
  const name = String(file?.name || '').toLowerCase()
  if (name.endsWith('.xlsx') || name.endsWith('.xls') || name.endsWith('.csv') || name.endsWith('.json')) {
    try {
      return await proposeFieldsFromTabular(file, documentFields)
    } catch {
      /* fall through to narrative */
    }
  }
  const text = await extractTextFromFile(file)
  return { ...proposeFieldsFromNarrative(text, documentFields), sourceText: text }
}

export { parseCsvText }
