/**
 * v1361 — Zip / bulk media matching by key or filename (PRD D5).
 */
import { ZIP_ALLOWED_EXTENSIONS, ZIP_MAX_ENTRY_BYTES } from './constants.js'

function extOf(name = '') {
  const i = String(name).lastIndexOf('.')
  return i >= 0 ? String(name).slice(i).toLowerCase() : ''
}

function stemOf(name = '') {
  const base = String(name).split(/[/\\]/).pop() || ''
  const i = base.lastIndexOf('.')
  return (i >= 0 ? base.slice(0, i) : base).trim().toLowerCase()
}

/**
 * Match zip entries to records.
 * @param {Array<{ name: string, data: Blob|ArrayBuffer|Uint8Array, size?: number }>} entries
 * @param {Array<{ id: string, keys: string[] }>} records — keys are display ids / names / codes
 */
export function matchZipEntries(entries = [], records = []) {
  const byKey = new Map()
  for (const rec of records) {
    for (const k of rec.keys || []) {
      const n = String(k || '').trim().toLowerCase()
      if (n) byKey.set(n, rec)
    }
  }
  const matched = []
  const orphans = []
  const rejected = []
  for (const entry of entries) {
    const name = entry.name || ''
    const size = entry.size ?? (entry.data?.byteLength || entry.data?.size || 0)
    const ext = extOf(name)
    if (!ZIP_ALLOWED_EXTENSIONS.includes(ext)) {
      rejected.push({ name, reason: `Type ${ext || '(none)'} is not allowed` })
      continue
    }
    if (size > ZIP_MAX_ENTRY_BYTES) {
      rejected.push({ name, reason: `File exceeds ${ZIP_MAX_ENTRY_BYTES} bytes` })
      continue
    }
    const stem = stemOf(name)
    const rec = byKey.get(stem) || byKey.get(String(name).trim().toLowerCase())
    if (!rec) {
      orphans.push(name)
      continue
    }
    matched.push({ recordId: rec.id, name, data: entry.data, size })
  }
  return { matched, orphans, rejected }
}

/** List entries from a browser File (zip) via dynamic jszip. */
export async function readZipEntries(file) {
  const JSZip = (await import('jszip')).default
  const zip = await JSZip.loadAsync(file)
  const entries = []
  const tasks = []
  zip.forEach((relativePath, zipEntry) => {
    if (zipEntry.dir) return
    if (relativePath.startsWith('__MACOSX/') || relativePath.split('/').pop()?.startsWith('.')) return
    tasks.push(
      zipEntry.async('uint8array').then((data) => {
        entries.push({ name: relativePath, data, size: data.byteLength })
      }),
    )
  })
  await Promise.all(tasks)
  return entries
}

export async function matchZipFile(file, records) {
  const entries = await readZipEntries(file)
  return matchZipEntries(entries, records)
}
