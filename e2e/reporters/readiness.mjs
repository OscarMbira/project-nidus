/**
 * Playwright reporter: collects each test's evidence record and writes the readiness report (v1360 S0, D10).
 *
 * Full gate runs (E2E_GATE_MODE=full) write the committed report to Documentation/Production_Readiness_Runs/;
 * other runs (smoke, single specs) write it into the run's evidence folder only, so ad-hoc runs do not pile up in
 * the repository. Set E2E_REPORT=commit / local / off to override. A run in which no test ran (e.g. --list) writes
 * nothing.
 */
import { execSync } from 'node:child_process'
import path from 'node:path'
import { writeReadinessReport } from '../helpers/report.js'
import { perfMode } from '../helpers/vitals.js'

const firstLine = (text) => String(text || '').replace(/\u001b\[[0-9;]*m/g, '').split('\n').find((l) => l.trim()) || ''

export default class ReadinessReporter {
  constructor() {
    this.records = new Map()
    this.startedAt = new Date().toISOString()
  }

  onTestEnd(test, result) {
    const attachment = result.attachments.find((a) => a.name === 'readiness-record' && a.body)
    const project = test.parent?.project()?.name || ''
    const record = attachment
      ? JSON.parse(attachment.body.toString())
      : { project, title: test.title, file: path.relative(process.cwd(), test.location.file), steps: [] }
    record.status = result.status
    record.durationMs = result.duration
    const skipNote = test.annotations.find((a) => a.type === 'skip')?.description
    record.error = result.status === 'skipped' ? skipNote || '' : firstLine(result.error?.message).slice(0, 300)
    this.records.set(test.id, record) // a retry replaces the earlier attempt
  }

  onEnd() {
    if (process.env.E2E_REPORT === 'off' || this.records.size === 0) return
    const runId = process.env.E2E_RUN_ID || this.startedAt.replace(/[:.]/g, '-')
    const evidenceDir = path.join('test-results', 'prod-gate', runId)
    let gitSha = process.env.GITHUB_SHA || ''
    if (!gitSha) {
      try { gitSha = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() } catch { gitSha = 'local' }
    }
    const commit = process.env.E2E_REPORT ? process.env.E2E_REPORT === 'commit' : process.env.E2E_GATE_MODE === 'full'
    const outDir = commit ? path.join(process.cwd(), 'Documentation', 'Production_Readiness_Runs') : path.join(process.cwd(), evidenceDir)
    const report = writeReadinessReport([...this.records.values()], {
      runId,
      gitSha,
      startedAt: this.startedAt,
      finishedAt: new Date().toISOString(),
      serve: process.env.E2E_SERVE === 'dev' ? 'development servers' : 'production builds (vite preview)',
      perfMode: perfMode(),
      evidenceDir,
    }, outDir)
    console.log(`\nReadiness verdict: ${report.verdict} — ${report.problems.length} problem(s), ${report.warnings.length} warning(s)`)
    console.log(`Readiness report: ${path.relative(process.cwd(), report.file)}`)
  }
}
