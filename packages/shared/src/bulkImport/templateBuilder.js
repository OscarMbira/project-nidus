/**
 * v1361 — Downloadable bulk templates with rule 71 legends (Excel / CSV / JSON).
 */

const LEGEND_SHEET_COLUMNS = [
  'field',
  'required',
  'data_type',
  'max_length',
  'allowed_values',
  'format_notes',
  'aliases',
]

function legendRows(columns = []) {
  return columns.map((c) => ({
    field: c.key || c.field,
    required: c.required === true || /^yes$/i.test(String(c.required || '')) ? 'Yes' : 'No',
    data_type: c.type || c.data_type || 'Text',
    max_length: c.max_length != null ? String(c.max_length) : '',
    allowed_values: Array.isArray(c.allowed || c.allowed_values)
      ? (c.allowed || c.allowed_values).join(' | ')
      : String(c.allowed || c.allowed_values || ''),
    format_notes: String(c.description || c.format_notes || c.format || ''),
    aliases: Array.isArray(c.aliases) ? c.aliases.join(', ') : String(c.aliases || ''),
  }))
}

function sampleFromColumns(columns = []) {
  const row = {}
  for (const c of columns) {
    const key = c.key || c.field
    if (!key) continue
    if (c.sample != null) row[key] = c.sample
    else if (Array.isArray(c.allowed) && c.allowed[0]) row[key] = c.allowed[0]
    else row[key] = ''
  }
  return row
}

/** Build an .xlsx ArrayBuffer with Instructions, Legend, and Data sheets. */
export async function buildExcelTemplate({ title = 'Import', columns = [], sampleRows = null, instructions = [] } = {}) {
  const XLSX = await import('xlsx')
  const wb = XLSX.utils.book_new()
  const instr = [
    [`${title} — bulk import template`],
    [''],
    ['1. Read the Legend sheet (data dictionary).'],
    ['2. Enter rows on the Data sheet (headers must stay in row 1).'],
    ['3. Do not rename the Legend or Instructions sheets.'],
    ['4. Upload this file in Migration Centre or the entity bulk-upload page.'],
    ...instructions.map((line) => [String(line)]),
  ]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(instr), 'Instructions')
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(legendRows(columns), { header: LEGEND_SHEET_COLUMNS }),
    'Legend',
  )
  const dataRows = sampleRows?.length ? sampleRows : [sampleFromColumns(columns)]
  const headers = columns.map((c) => c.key || c.field).filter(Boolean)
  const aoa = [headers, ...dataRows.map((r) => headers.map((h) => (r[h] == null ? '' : r[h])))]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'Data')
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' })
}

/** CSV text with # DATA DICTIONARY block (rule 71). */
export function buildCsvTemplate({ title = 'Import', columns = [], sampleRows = null } = {}) {
  const lines = [
    `# DATA DICTIONARY — ${title}`,
    '# field | required | data_type | max_length | allowed_values | format_notes | aliases',
  ]
  for (const row of legendRows(columns)) {
    lines.push(
      `# ${row.field} | ${row.required} | ${row.data_type} | ${row.max_length} | ${row.allowed_values} | ${row.format_notes} | ${row.aliases}`,
    )
  }
  lines.push('#')
  const headers = columns.map((c) => c.key || c.field).filter(Boolean)
  lines.push(headers.join(','))
  const dataRows = sampleRows?.length ? sampleRows : [sampleFromColumns(columns)]
  for (const r of dataRows) {
    lines.push(
      headers
        .map((h) => {
          const v = r[h] == null ? '' : String(r[h])
          return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v
        })
        .join(','),
    )
  }
  return `${lines.join('\n')}\n`
}

/** JSON with DATA_DICTIONARY + rows. */
export function buildJsonTemplate({ title = 'Import', columns = [], sampleRows = null } = {}) {
  return `${JSON.stringify(
    {
      title,
      DATA_DICTIONARY: legendRows(columns),
      rows: sampleRows?.length ? sampleRows : [sampleFromColumns(columns)],
    },
    null,
    2,
  )}\n`
}

export function downloadBlob(filename, blob) {
  if (typeof document === 'undefined') return
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

export async function downloadTemplate(format, opts) {
  const base = (opts.filenameBase || opts.title || 'import').replace(/\s+/g, '_').toLowerCase()
  if (format === 'xlsx') {
    const buf = await buildExcelTemplate(opts)
    downloadBlob(`${base}_template.xlsx`, new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
    return
  }
  if (format === 'json') {
    downloadBlob(`${base}_template.json`, new Blob([buildJsonTemplate(opts)], { type: 'application/json' }))
    return
  }
  downloadBlob(`${base}_template.csv`, new Blob([buildCsvTemplate(opts)], { type: 'text/csv;charset=utf-8' }))
}
