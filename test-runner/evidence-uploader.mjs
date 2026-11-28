/**
 * Copy local gate evidence. Optional Supabase upload when env is present.
 */
import fs from 'node:fs'
import path from 'node:path'

/**
 * @param {object} opts
 * @param {string} opts.runId
 * @param {string} [opts.sourceDir]
 * @param {string} [opts.destDir]
 */
export function copyEvidenceLocal({
  runId,
  sourceDir = path.join(process.cwd(), 'test-results'),
  destDir,
}) {
  const dest = destDir || path.join(process.cwd(), 'test-results', 'prod-gate', runId, 'runner-copy')
  fs.mkdirSync(dest, { recursive: true })
  copyRecursive(sourceDir, dest, { skip: ['prod-gate'] })
  return dest
}

function copyRecursive(src, dest, { skip = [] } = {}) {
  if (!fs.existsSync(src)) return
  const entries = fs.readdirSync(src, { withFileTypes: true })
  for (const e of entries) {
    if (skip.includes(e.name)) continue
    const from = path.join(src, e.name)
    const to = path.join(dest, e.name)
    if (e.isDirectory()) {
      fs.mkdirSync(to, { recursive: true })
      copyRecursive(from, to, { skip })
    } else {
      fs.copyFileSync(from, to)
    }
  }
}

/**
 * Optional: upload to Supabase Storage bucket `testing-centre-evidence`.
 * Requires E2E_EVIDENCE_UPLOAD=1 and SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY.
 */
export async function uploadEvidenceIfConfigured(localDir, runId) {
  if (process.env.E2E_EVIDENCE_UPLOAD !== '1') {
    return { uploaded: false, reason: 'E2E_EVIDENCE_UPLOAD not set' }
  }
  const url = process.env.SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) {
    return { uploaded: false, reason: 'Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY' }
  }
  // Keep dependency-free: use fetch to Storage REST if files are small; otherwise leave local.
  return {
    uploaded: false,
    reason: 'Local evidence retained; wire multipart upload when bucket credentials are confirmed',
    localDir,
    runId,
    bucket: 'testing-centre-evidence',
  }
}
