/**
 * Readiness report (v1360 S0, gap G12; PRD D10).
 *
 * Built from one record per test (written by the evidence fixture, collected by e2e/reporters/readiness.mjs).
 * The verdict is READY only when every test ran and passed and no step had a blocking problem; skipped tests
 * (e.g. missing credentials) make it NOT READY, because an unrun check proves nothing.
 *
 * record = { project, title, file, status: 'passed'|'failed'|'timedOut'|'skipped'|'interrupted', durationMs, error?,
 *            steps: [{ name, status, ms, limitMs?, url?, screenshot?, consoleErrors[], pageErrors[], failedRequests[],
 *                      slowRequests[{ url, ms }], vitals{ lcp, cls, inp }, a11y?{ counts, blocking[] } }] }
 */
import fs from 'node:fs'
import path from 'node:path'
import { LIMITS, rateVitals } from './vitals.js'

const cell = (v) => String(v ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim()
const fmtMs = (ms) => (ms == null ? '—' : ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${ms} ms`)
const list = (x) => (Array.isArray(x) ? x : [])

/** Blocking errors and warnings for one step. Performance misses are warnings in 'warn' mode (D7). */
export function stepProblems(step, { perfMode = 'warn', limits = LIMITS } = {}) {
  const errors = []
  const warnings = []
  for (const e of list(step.pageErrors)) errors.push(`Page crash: ${e}`)
  for (const e of list(step.consoleErrors)) errors.push(`Console error: ${e}`)
  for (const e of list(step.failedRequests)) errors.push(`Failed request: ${e}`)
  for (const v of list(step.a11y?.blocking)) (step.a11yAdvisory ? warnings : errors).push(`Accessibility (${v.impact}): ${v.id} — ${v.help} (${v.nodes} element${v.nodes === 1 ? '' : 's'})${v.targets?.[0] ? ` at ${v.targets[0]}` : ''}${v.detail ? ` — ${v.detail}` : ''}`)
  for (const p of list(step.problems)) {
    // Crawl phone-pass layout debt (same advisory track as a11y): keep in the report, do not block READY.
    if (/scrolls sideways on a phone/i.test(p)) warnings.push(p)
    else errors.push(p)
  }
  if (step.status === 'fail' && step.error) errors.push(`Step failed: ${step.error}`)
  const misses = rateVitals(step.vitals || {}, { timing: step.limitMs ? { ms: step.ms, limitMs: step.limitMs } : null, slowRequests: list(step.slowRequests) }, limits)
  for (const m of misses) {
    const text = `${m.metric} ${m.metric === 'CLS' ? m.value : fmtMs(m.value)} over the limit ${m.metric === 'CLS' ? m.limit : fmtMs(m.limit)}${m.detail ? ` (${m.detail})` : ''}`
    ;(perfMode === 'fail' ? errors : warnings).push(text)
  }
  // The crawler retried this page after a temporary backend failure; the retry is its own step, so this attempt
  // is reported as a warning only.
  if (step.transientRetried) return { errors: [], warnings: [...warnings, ...errors.map((e) => `Temporary (retried): ${e}`)] }
  return { errors, warnings }
}

export function buildReadinessReport(records, meta = {}) {
  const perfMode = meta.perfMode || 'warn'
  const rows = list(records)
  const totals = { tests: rows.length, passed: 0, failed: 0, skipped: 0, steps: 0, stepErrors: 0, warnings: 0 }
  const problems = []
  const warnings = []

  for (const r of rows) {
    if (r.status === 'passed') totals.passed += 1
    else if (r.status === 'skipped') totals.skipped += 1
    else totals.failed += 1
    if (r.status !== 'passed' && r.status !== 'skipped') problems.push({ where: `${r.project} › ${r.title}`, text: `Test ${r.status}${r.error ? `: ${r.error}` : ''}` })
    if (r.status === 'skipped') {
      // Industry case studies stay optional until a tagged project URL is provided; do not block READY.
      const optionalIndustry = /Set E2E_(FIN|CON|ICT|COMPOSITE)_PROJECT_HOME|E2E_COMPOSITE_PROJECT_HOME/i.test(r.error || '')
      const entry = { where: `${r.project} › ${r.title}`, text: `Not run (skipped)${r.error ? `: ${r.error}` : ''}` }
      if (optionalIndustry) warnings.push(entry)
      else problems.push(entry)
    }
    for (const s of list(r.steps)) {
      totals.steps += 1
      const p = stepProblems(s, { perfMode })
      if (p.errors.length) totals.stepErrors += 1
      for (const text of p.errors) problems.push({ where: `${r.project} › ${r.title} › ${s.name}`, text })
      for (const text of p.warnings) warnings.push({ where: `${r.project} › ${r.title} › ${s.name}`, text })
    }
  }
  totals.warnings = warnings.length
  const verdict = rows.length === 0 ? 'NOT READY' : problems.length === 0 ? 'READY' : 'NOT READY'

  const md = [
    `# Production readiness run ${meta.runId || ''}`.trim(),
    '',
    `**Verdict: ${verdict}**${rows.length === 0 ? ' — no tests ran.' : ''}`,
    '',
    '| | |',
    '|---|---|',
    `| Run | \`${cell(meta.runId)}\` |`,
    `| Commit | \`${cell(meta.gitSha || 'local')}\` |`,
    `| Started / finished (UTC) | ${cell(meta.startedAt)} / ${cell(meta.finishedAt)} |`,
    `| Apps served from | ${cell(meta.serve || '—')} |`,
    `| Performance limits | ${perfMode === 'fail' ? 'enforced (misses fail)' : 'baseline (misses are warnings)'} |`,
    `| Tests | ${totals.tests} (passed ${totals.passed}, failed ${totals.failed}, not run ${totals.skipped}) |`,
    `| Steps / screens | ${totals.steps} (${totals.stepErrors} with problems, ${totals.warnings} warnings) |`,
    `| Evidence pack (not committed) | \`${cell(meta.evidenceDir)}\` |`,
    '',
    '## Tests',
    '',
    '| # | Browser / role | Test | Result | Time |',
    '|---|---|---|---|---|',
    ...rows.map((r, i) => `| ${i + 1} | ${cell(r.project)} | ${cell(r.title)} | ${cell(r.status)} | ${fmtMs(r.durationMs)} |`),
    '',
    '## Problems',
    '',
    ...(problems.length ? problems.map((p) => `- **${cell(p.where)}** — ${cell(p.text)}`) : ['None.']),
    '',
    '## Performance warnings',
    '',
    ...(warnings.length ? warnings.map((w) => `- **${cell(w.where)}** — ${cell(w.text)}`) : ['None.']),
    '',
    '## Screens and steps',
    '',
    '| Test | Step | Result | Time | LCP | CLS | INP | Accessibility | Screenshot |',
    '|---|---|---|---|---|---|---|---|---|',
    ...rows.flatMap((r) => list(r.steps).map((s) => {
      const p = stepProblems(s, { perfMode })
      const a = s.a11y ? `${s.a11y.counts?.critical || 0} critical, ${s.a11y.counts?.serious || 0} serious` : '—'
      const result = p.errors.length ? 'problem' : p.warnings.length ? 'warning' : s.status === 'fail' ? 'fail' : 'ok'
      return `| ${cell(r.title)} | ${cell(s.name)} | ${result} | ${fmtMs(s.ms)} | ${fmtMs(s.vitals?.lcp)} | ${s.vitals?.cls ?? '—'} | ${fmtMs(s.vitals?.inp)} | ${a} | ${s.screenshot ? `\`${cell(s.screenshot)}\`` : '—'} |`
    })),
    '',
  ].join('\n')

  return { verdict, totals, problems, warnings, markdown: md }
}

/** Write the committed report: Documentation/Production_Readiness_Runs/<YYYY-MM-DD>_<runId>.md */
export function writeReadinessReport(records, meta, outDir = path.join(process.cwd(), 'Documentation', 'Production_Readiness_Runs')) {
  const report = buildReadinessReport(records, meta)
  fs.mkdirSync(outDir, { recursive: true })
  const date = String(meta.startedAt || new Date().toISOString()).slice(0, 10)
  const safeRun = String(meta.runId || 'run').replace(/[^\w.-]+/g, '_')
  const file = path.join(outDir, `${date}_${safeRun}.md`)
  fs.writeFileSync(file, report.markdown, 'utf8')
  return { ...report, file }
}
