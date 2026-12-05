/**
 * v1361 — Bulk Import Engine constants (Migration Centre).
 */

/** Duplicate handling per job (PRD D8). */
export const DUPLICATE_MODES = Object.freeze({
  INSERT: 'insert',
  UPDATE: 'update',
  SKIP: 'skip',
})

export const DUPLICATE_MODE_OPTIONS = [
  { value: DUPLICATE_MODES.INSERT, label: 'Insert only (fail duplicates)' },
  { value: DUPLICATE_MODES.UPDATE, label: 'Update existing' },
  { value: DUPLICATE_MODES.SKIP, label: 'Skip duplicates' },
]

/** Sync vs background (PRD D3). Either threshold trips the background path. */
export const IMPORT_ASYNC_ROW_THRESHOLD = 5000
export const IMPORT_ASYNC_BYTE_THRESHOLD = 5 * 1024 * 1024

export const IMPORT_JOB_STATUSES = Object.freeze({
  DRAFT: 'draft',
  UPLOADED: 'uploaded',
  MAPPING: 'mapping',
  DRY_RUN: 'dry_run',
  AWAITING_CONFIRM: 'awaiting_confirm',
  QUEUED: 'queued',
  PROCESSING: 'processing',
  COMPLETED: 'completed',
  FAILED: 'failed',
  CANCELLED: 'cancelled',
})

export const IMPORT_ROW_STATUSES = Object.freeze({
  PENDING: 'pending',
  PASS: 'pass',
  FAIL: 'fail',
  SKIPPED: 'skipped',
  INSERTED: 'inserted',
  UPDATED: 'updated',
})

export const IMPORT_APPS = Object.freeze({
  PLATFORM: 'platform',
  SIMULATOR: 'simulator',
  PLANNER: 'planner',
})

/** Max zip entry size (50 MB) and allowed media extensions for attach matching. */
export const ZIP_MAX_ENTRY_BYTES = 50 * 1024 * 1024
export const ZIP_ALLOWED_EXTENSIONS = Object.freeze([
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.csv', '.txt',
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.heic',
  '.ppt', '.pptx', '.msg', '.eml',
])

export function shouldProcessInBackground({ rowCount = 0, byteSize = 0 } = {}) {
  return rowCount >= IMPORT_ASYNC_ROW_THRESHOLD || byteSize >= IMPORT_ASYNC_BYTE_THRESHOLD
}
