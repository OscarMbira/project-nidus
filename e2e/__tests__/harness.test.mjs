// v1360 S0 — unit tests for the e2e harness (no browser): node --test e2e/__tests__/
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parseMenuPath, exactText, extractReference, normaliseFormSpec } from '../helpers/strict.js'
import { rateVitals } from '../helpers/vitals.js'
import { summariseAxe } from '../helpers/a11y.js'
import { stepProblems, buildReadinessReport, writeReadinessReport } from '../helpers/report.js'
import { previewCommand, selectedApps } from '../serve-builds.mjs'
import ReadinessReporter from '../reporters/readiness.mjs'

const LIMITS = { lcpMs: 2500, cls: 0.1, inpMs: 200, requestMs: 5000 }
const cleanStep = (over = {}) => ({ name: 'Open list', status: 'pass', ms: 900, consoleErrors: [], pageErrors: [], failedRequests: [], slowRequests: [], vitals: { lcp: 1200, cls: 0.01, inp: 80 }, a11y: { counts: { critical: 0, serious: 0 }, blocking: [] }, ...over })

test('parseMenuPath splits on › and >, and refuses an empty path', () => {
  assert.deepEqual(parseMenuPath('Plan & Schedule › Risks'), ['Plan & Schedule', 'Risks'])
  assert.deepEqual(parseMenuPath(' Deliver > Testing >Defects '), ['Deliver', 'Testing', 'Defects'])
  assert.throws(() => parseMenuPath('  '), /Empty sidebar path/)
})

test('exactText matches the whole label only, with special characters escaped', () => {
  assert.ok(exactText('Plan & Schedule (core)').test('  Plan & Schedule (core) '))
  assert.ok(!exactText('Risks').test('Risks and Issues'))
})

test('extractReference finds the record reference in a success message', () => {
  assert.equal(extractReference('Record RSK-0007 was created.'), 'RSK-0007')
  assert.equal(extractReference('Project PRJ-2026-0012 updated'), 'PRJ-2026-0012')
  assert.equal(extractReference('Saved successfully'), null)
})

test('normaliseFormSpec fills defaults and rejects malformed specs loudly', () => {
  const spec = normaliseFormSpec({ name: 'Risk', fields: [{ label: 'Title', value: 'Port delay', required: true }] })
  assert.equal(spec.requireReference, true)
  assert.equal(spec.audit, true)
  assert.equal(spec.unsavedGuard, true)
  assert.deepEqual(spec.fields[0].invalid, [])
  assert.throws(() => normaliseFormSpec({ name: 'Risk', fields: [] }), /fields are required/)
  assert.throws(() => normaliseFormSpec({ name: 'Risk', fields: [{ label: 'Title' }] }), /has no value/)
  assert.throws(() => normaliseFormSpec({ name: 'Risk', fields: [{ label: 'Cost', value: 5, invalid: [{ value: -1 }] }] }), /needs value and message/)
})

test('rateVitals reports each limit that is exceeded, and nothing for unmeasured values', () => {
  assert.deepEqual(rateVitals({ lcp: 2400, cls: 0.05, inp: 150 }, {}, LIMITS), [])
  assert.deepEqual(rateVitals({ lcp: null, cls: null, inp: null }, {}, LIMITS), [])
  const misses = rateVitals({ lcp: 3100, cls: 0.2, inp: 350 }, { timing: { ms: 4500, limitMs: 4000 }, slowRequests: [{ url: 'https://x.example/rest', ms: 6200 }] }, LIMITS)
  assert.deepEqual(misses.map((m) => m.metric), ['LCP', 'CLS', 'INP', 'Time', 'Request'])
})

test('summariseAxe counts by impact and keeps serious / critical as blocking', () => {
  const s = summariseAxe({ violations: [
    { id: 'color-contrast', impact: 'serious', help: 'Contrast', nodes: [{ target: ['.a'] }, { target: ['.b'] }] },
    { id: 'region', impact: 'moderate', help: 'Landmarks', nodes: [{ target: ['main'] }] },
  ] })
  assert.equal(s.counts.serious, 1)
  assert.equal(s.counts.moderate, 1)
  assert.deepEqual(s.blocking.map((v) => v.id), ['color-contrast'])
  assert.deepEqual(s.blocking[0].targets, ['.a', '.b'])
})

test('stepProblems: crashes, console errors, failed requests and serious accessibility issues block', () => {
  assert.deepEqual(stepProblems(cleanStep(), { limits: LIMITS }), { errors: [], warnings: [] })
  const p = stepProblems(cleanStep({
    pageErrors: ['TypeError: x is undefined'],
    consoleErrors: ['Failed to load resource'],
    failedRequests: ['400 POST https://x.example/rest/v1/rpc/invite'],
    a11y: { counts: { serious: 1 }, blocking: [{ id: 'label', impact: 'serious', help: 'Form elements must have labels', nodes: 2 }] },
  }), { limits: LIMITS })
  assert.equal(p.errors.length, 4)
  assert.match(p.errors[3], /Accessibility \(serious\): label/)
})

test('stepProblems: performance misses warn on the baseline and fail once enforced', () => {
  const slow = cleanStep({ ms: 7000, limitMs: 6000, vitals: { lcp: 3000, cls: 0, inp: 50 } })
  const warn = stepProblems(slow, { perfMode: 'warn', limits: LIMITS })
  assert.equal(warn.errors.length, 0)
  assert.equal(warn.warnings.length, 2)
  assert.equal(stepProblems(slow, { perfMode: 'fail', limits: LIMITS }).errors.length, 2)
})

test('stepProblems: advisory accessibility findings are warnings, not errors', () => {
  const step = cleanStep({ a11yAdvisory: true, a11y: { counts: { serious: 1 }, blocking: [{ id: 'label', impact: 'serious', help: 'Form elements must have labels', nodes: 9 }] } })
  const p = stepProblems(step, { limits: LIMITS })
  assert.equal(p.errors.length, 0)
  assert.match(p.warnings[0], /Accessibility \(serious\): label/)
})

test('buildReadinessReport: READY only when every test ran and passed with clean steps', () => {
  const ok = { project: 'platform-chromium', title: 'PS-01', status: 'passed', durationMs: 60000, steps: [cleanStep()] }
  assert.equal(buildReadinessReport([ok]).verdict, 'READY')
  assert.equal(buildReadinessReport([]).verdict, 'NOT READY')
  assert.equal(buildReadinessReport([ok, { ...ok, title: 'PS-02', status: 'skipped', error: 'No credentials', steps: [] }]).verdict, 'NOT READY')
  assert.equal(
    buildReadinessReport([ok, { ...ok, title: 'CS-IND-FIN', status: 'skipped', error: 'Set E2E_FIN_PROJECT_HOME to a FIN-tagged project URL', steps: [] }]).verdict,
    'READY',
  )
  const bad = buildReadinessReport([{ ...ok, steps: [cleanStep({ consoleErrors: ['boom | with pipe'] })] }])
  assert.equal(bad.verdict, 'NOT READY')
  assert.match(bad.markdown, /boom \\\| with pipe/)
  assert.match(bad.markdown, /\*\*Verdict: NOT READY\*\*/)
})

test('writeReadinessReport writes <date>_<run>.md', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nidus-report-'))
  const out = writeReadinessReport([], { runId: '2026-11-28T10-00-00-000Z', startedAt: '2026-11-28T10:00:00.000Z' }, dir)
  assert.equal(path.basename(out.file), '2026-11-28_2026-11-28T10-00-00-000Z.md')
  assert.match(fs.readFileSync(out.file, 'utf8'), /Verdict: NOT READY/)
})

test('serve-builds: preview command per app on its port; unknown apps refused', () => {
  assert.match(previewCommand('platform'), /--filter @nidus\/platform-app exec vite preview --port 5173 --strictPort/)
  assert.match(previewCommand('planner'), /--port 5176/)
  assert.deepEqual(selectedApps(['node', 'x', '--apps', 'platform,planner']), ['platform', 'planner'])
  assert.throws(() => selectedApps(['node', 'x', '--apps', 'admin']), /Unknown app/)
})

test('readiness reporter: uses the evidence record, keeps the last retry, records skip reasons', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nidus-reporter-'))
  const cwd = process.cwd()
  const env = { ...process.env }
  try {
    process.chdir(dir)
    process.env.E2E_REPORT = 'local'
    process.env.E2E_RUN_ID = 'unit-run'
    const r = new ReadinessReporter()
    const project = { name: 'platform-chromium' }
    const mk = (id, title, annotations = []) => ({ id, title, annotations, location: { file: path.join(dir, 'a.spec.js') }, parent: { project: () => project } })
    const record = { project: 'platform-chromium', title: 'PS-01', steps: [cleanStep()] }
    r.onTestEnd(mk('t1', 'PS-01'), { status: 'failed', duration: 10, error: { message: 'first try' }, attachments: [] })
    r.onTestEnd(mk('t1', 'PS-01'), { status: 'passed', duration: 20, attachments: [{ name: 'readiness-record', body: Buffer.from(JSON.stringify(record)) }] })
    r.onTestEnd(mk('t2', 'PS-02', [{ type: 'skip', description: 'Set E2E_PLATFORM_USER' }]), { status: 'skipped', duration: 0, attachments: [] })
    const records = [...r.records.values()]
    assert.equal(records.length, 2)
    assert.equal(records[0].status, 'passed')
    assert.equal(records[0].steps.length, 1)
    assert.equal(records[1].error, 'Set E2E_PLATFORM_USER')
    const log = console.log
    console.log = () => {}
    try { r.onEnd() } finally { console.log = log }
    const written = fs.readdirSync(path.join(dir, 'test-results', 'prod-gate', 'unit-run'))
    assert.equal(written.length, 1)
    // A run in which nothing ran (e.g. --list) writes no report.
    const empty = new ReadinessReporter()
    process.env.E2E_RUN_ID = 'unit-empty'
    empty.onEnd()
    assert.equal(fs.existsSync(path.join(dir, 'test-results', 'prod-gate', 'unit-empty')), false)
  } finally {
    process.chdir(cwd)
    process.env = env
  }
})

test('stepProblems: a page retried after a temporary backend failure reports that attempt as warnings', () => {
  const p = stepProblems(cleanStep({ transientRetried: true, failedRequests: ['503 GET https://x.example/rest/v1/users'] }), { limits: LIMITS })
  assert.equal(p.errors.length, 0)
  assert.match(p.warnings[0], /^Temporary \(retried\): Failed request: 503/)
})

test('stepProblems: phone sideways scroll is advisory (warning), not a blocking error', () => {
  const p = stepProblems(
    cleanStep({ problems: ['Page scrolls sideways on a phone (48px wider than the screen)'] }),
    { limits: LIMITS },
  )
  assert.equal(p.errors.length, 0)
  assert.match(p.warnings[0], /scrolls sideways on a phone/)
})

test('assertWithinBudget: warn mode logs and returns; fail mode throws', async () => {
  const { assertWithinBudget } = await import('../fixtures/budgets.js')
  const prev = process.env.E2E_PERF_MODE
  try {
    process.env.E2E_PERF_MODE = 'warn'
    const soft = assertWithinBudget(5000, 4000, 'list')
    assert.equal(soft.ok, false)
    assert.match(soft.message, /5000ms > 4000ms/)
    process.env.E2E_PERF_MODE = 'fail'
    assert.throws(() => assertWithinBudget(5000, 4000, 'list'), /5000ms > 4000ms/)
    assert.equal(assertWithinBudget(1000, 4000, 'list').ok, true)
  } finally {
    if (prev == null) delete process.env.E2E_PERF_MODE
    else process.env.E2E_PERF_MODE = prev
  }
})
