import fs from 'node:fs'
import path from 'node:path'

/**
 * Write / append EVIDENCE_INDEX.md for a gate run.
 * @param {object} opts
 * @param {string} opts.evidenceRoot
 * @param {string} opts.runId
 * @param {Array<{ id: string, status: string, notes?: string }>} opts.cases
 * @param {Array<{ name: string, status: string, file: string }>} [opts.steps]
 * @param {Array<{ label: string, elapsedMs: number, budgetMs: number, ok: boolean }>} [opts.timings]
 * @param {object} [opts.meta]
 */
export function writeEvidenceIndex({
  evidenceRoot,
  runId,
  cases,
  steps = [],
  timings = [],
  meta = {},
}) {
  fs.mkdirSync(evidenceRoot, { recursive: true })
  const lines = [
    `# Production-readiness evidence index`,
    '',
    `- Run id: \`${runId}\``,
    `- Git SHA: \`${meta.gitSha || process.env.GITHUB_SHA || 'local'}\``,
    `- Started (UTC): ${meta.startedAt || ''}`,
    `- Finished (UTC): ${new Date().toISOString()}`,
    `- Platform URL: ${meta.platformUrl || process.env.E2E_PLATFORM_URL || ''}`,
    `- Simulator URL: ${meta.simulatorUrl || process.env.E2E_SIMULATOR_URL || ''}`,
    `- Planner URL: ${meta.plannerUrl || process.env.E2E_PLANNER_URL || ''}`,
    '',
    '## Case results',
    '',
    '| Case | Status | Notes |',
    '|------|--------|-------|',
    ...cases.map((c) => `| ${c.id} | ${c.status} | ${c.notes || ''} |`),
    '',
    '## Screenshots',
    '',
    '| Step | Status | File |',
    '|------|--------|------|',
    ...steps.map((s) => `| ${s.name} | ${s.status} | \`${s.file}\` |`),
    '',
    '## Performance',
    '',
    '| Probe | Elapsed (ms) | Budget (ms) | OK |',
    '|-------|--------------|-------------|----|',
    ...timings.map((t) => `| ${t.label} | ${t.elapsedMs} | ${t.budgetMs} | ${t.ok ? 'yes' : 'NO'} |`),
    '',
  ]
  const file = path.join(evidenceRoot, 'EVIDENCE_INDEX.md')
  fs.writeFileSync(file, lines.join('\n'), 'utf8')
  return file
}
