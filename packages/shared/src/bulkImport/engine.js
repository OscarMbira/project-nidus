/**
 * v1361 — Bulk Import Engine: dry-run → confirm → commit (+ failed-row export).
 */
import { applyMapping, autoMatch, dictionaryFromColumns, needsMapping, readTabularFile } from '../utils/importMapping.js'
import { DUPLICATE_MODES, IMPORT_ROW_STATUSES, shouldProcessInBackground } from './constants.js'
import { buildCsvTemplate } from './templateBuilder.js'

function blank(v) {
  return v == null || String(v).trim() === ''
}

/** Required-field + enum checks shared by adapters that don't override fully. */
export function baseValidateRow(row, columns = []) {
  const errors = []
  const dict = dictionaryFromColumns(columns)
  for (const col of dict) {
    const v = row?.[col.key]
    if (col.required && blank(v)) errors.push(`${col.label || col.key} is required`)
    if (!blank(v) && col.allowed?.length) {
      const ok = col.allowed.some((a) => String(a).toLowerCase() === String(v).trim().toLowerCase())
      if (!ok) errors.push(`${col.label || col.key} must be one of: ${col.allowed.join(', ')}`)
    }
  }
  return errors
}

/**
 * Run dry-run for mapped rows against an adapter.
 * @returns {{ results: object[], summary: object, canConfirm: boolean }}
 */
export async function runDryRun({ adapter, rows = [], ctx = {}, duplicateMode = DUPLICATE_MODES.INSERT } = {}) {
  if (!adapter?.validateRow) throw new Error('Adapter is missing validateRow')
  const results = []
  let pass = 0
  let fail = 0
  let skip = 0
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i] || {}
    let result = await adapter.validateRow(row, { ...ctx, duplicateMode, index: i })
    if (!result || typeof result !== 'object') {
      result = { index: i, status: 'fail', errors: ['Validator returned nothing'], normalized: row }
    }
    result.index = i
    if (!result.normalized) result.normalized = row

    if (result.status === 'pass' && adapter.findExisting && duplicateMode !== DUPLICATE_MODES.INSERT) {
      const existing = await adapter.findExisting(result.normalized, ctx)
      if (existing?.id) {
        result.existingId = existing.id
        result.matchKey = existing.displayId || existing.id
        if (duplicateMode === DUPLICATE_MODES.SKIP) {
          result.status = 'skip'
          result.action = 'skip'
        } else if (duplicateMode === DUPLICATE_MODES.UPDATE) {
          result.action = 'update'
        }
      } else {
        result.action = 'insert'
      }
    } else if (result.status === 'pass') {
      if (adapter.findExisting && duplicateMode === DUPLICATE_MODES.INSERT) {
        const existing = await adapter.findExisting(result.normalized, ctx)
        if (existing?.id) {
          result.status = 'fail'
          result.errors = [...(result.errors || []), `Duplicate (${existing.displayId || existing.id}); choose Update or Skip`]
        } else {
          result.action = 'insert'
        }
      } else {
        result.action = result.action || 'insert'
      }
    }

    if (result.status === 'pass') pass += 1
    else if (result.status === 'skip') skip += 1
    else {
      result.status = 'fail'
      fail += 1
    }
    results.push(result)
  }
  return {
    results,
    summary: { total: rows.length, pass, fail, skip },
    canConfirm: fail === 0 && (pass > 0 || skip > 0),
  }
}

/**
 * Commit dry-run pass/skip rows. Never writes fail rows.
 */
export async function runCommit({ adapter, dryRunResults = [], ctx = {}, duplicateMode = DUPLICATE_MODES.INSERT, onProgress } = {}) {
  if (!adapter?.commitRow) throw new Error('Adapter is missing commitRow')
  const out = []
  let inserted = 0
  let updated = 0
  let skipped = 0
  let failed = 0
  for (const r of dryRunResults) {
    if (r.status === 'fail') {
      out.push({ index: r.index, status: IMPORT_ROW_STATUSES.FAIL, error: (r.errors || []).join('; ') })
      failed += 1
      continue
    }
    if (r.status === 'skip' || r.action === 'skip') {
      out.push({ index: r.index, status: IMPORT_ROW_STATUSES.SKIPPED, recordId: r.existingId })
      skipped += 1
      onProgress?.(out.length, dryRunResults.length)
      continue
    }
    try {
      const committed = await adapter.commitRow(r.normalized, {
        ...ctx,
        duplicateMode,
        existingId: r.existingId,
        action: r.action || 'insert',
      })
      const status = committed?.status || (r.action === 'update' ? IMPORT_ROW_STATUSES.UPDATED : IMPORT_ROW_STATUSES.INSERTED)
      if (status === IMPORT_ROW_STATUSES.UPDATED || status === 'updated') updated += 1
      else if (status === IMPORT_ROW_STATUSES.SKIPPED || status === 'skipped') skipped += 1
      else if (status === IMPORT_ROW_STATUSES.FAIL || status === 'fail') failed += 1
      else inserted += 1
      out.push({
        index: r.index,
        status,
        recordId: committed?.recordId || committed?.id,
        displayId: committed?.displayId,
        error: committed?.error,
      })
    } catch (err) {
      failed += 1
      out.push({ index: r.index, status: IMPORT_ROW_STATUSES.FAIL, error: err?.message || String(err) })
    }
    onProgress?.(out.length, dryRunResults.length)
  }
  return { results: out, summary: { inserted, updated, skipped, failed, total: dryRunResults.length } }
}

/** Parse file + optional mapping into template-keyed rows. */
export async function prepareRowsFromFile({ file, columns, mapping = null, conversions = {} } = {}) {
  const { headers, rows } = await readTabularFile(file)
  const dictionary = dictionaryFromColumns(columns)
  const map = mapping || autoMatch(headers, dictionary)
  const mapped = applyMapping(rows, map, conversions)
  return {
    headers,
    sourceRows: rows,
    rows: mapped,
    mapping: map,
    needsMapping: needsMapping(headers, dictionary),
    byteSize: file?.size || 0,
    background: shouldProcessInBackground({ rowCount: mapped.length, byteSize: file?.size || 0 }),
  }
}

/** Failed / skipped rows as CSV for re-import. */
export function exportFailedRowsCsv({ title = 'failed_rows', columns = [], dryRunResults = [] } = {}) {
  const failed = dryRunResults.filter((r) => r.status === 'fail' || r.status === IMPORT_ROW_STATUSES.FAIL)
  const headers = [...columns.map((c) => c.key || c.field).filter(Boolean), 'errors']
  const sampleRows = failed.map((r) => ({
    ...(r.normalized || {}),
    errors: (r.errors || [r.error]).filter(Boolean).join('; '),
  }))
  return buildCsvTemplate({
    title,
    columns: [
      ...columns,
      { key: 'errors', label: 'errors', required: false, type: 'Text', description: 'Why the row failed (do not upload this column back).' },
    ],
    sampleRows: sampleRows.length ? sampleRows : [{ errors: '' }],
  })
}

export function downloadFailedRows(opts) {
  const csv = exportFailedRowsCsv(opts)
  if (typeof document === 'undefined') return csv
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${(opts.filenameBase || 'failed_rows').replace(/\s+/g, '_')}.csv`
  a.click()
  URL.revokeObjectURL(url)
  return csv
}
