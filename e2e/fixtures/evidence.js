/**
 * Evidence fixture (v1360 S0, gaps G5 / G6 / G12).
 *
 *   await evidence.step('Open the risk register', async () => { … }, { limitMs: LIMITS.listMs })
 *
 * Every step records: screenshot, time taken, console errors, uncaught page errors, failed requests (network failure
 * or HTTP ≥ 400), slow requests (> 5 s), LCP / CLS / INP and an axe accessibility scan. A step FAILS when it throws or
 * has a blocking problem (page crash, console error, failed request, serious / critical accessibility issue);
 * performance misses are warnings until E2E_PERF_MODE=fail (D7). The test's record is attached as JSON for the
 * readiness reporter (e2e/reporters/readiness.mjs).
 */
import fs from 'node:fs'
import path from 'node:path'
import { test as base } from '@playwright/test'
import { VITALS_INIT_SCRIPT, readVitals, resetVitals, LIMITS, perfMode } from '../helpers/vitals.js'
import { prepareWindow } from '../helpers/window.js'
import { scanA11y } from '../helpers/a11y.js'
import { stepProblems } from '../helpers/report.js'

const runId = process.env.E2E_RUN_ID || new Date().toISOString().replace(/[:.]/g, '-')
const evidenceRoot = path.join(process.cwd(), 'test-results', 'prod-gate', runId)
const slug = (text, max = 60) => String(text).replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, max) || 'step'

// Network noise that is not a defect: navigation cancelling in-flight requests, browser extensions,
// analytics, and third-party CDNs (fonts) whose outages are not product defects.
const IGNORED_FAILURES = /ERR_ABORTED|NS_BINDING_ABORTED|NS_ERROR_ABORT|cancelled|chrome-extension:|favicon\.ico|fonts\.googleapis\.com|fonts\.gstatic\.com|www\.google-analytics\.com|www\.googletagmanager\.com/i

/** Records everything the page reports; `since(mark)` returns what happened after a mark. */
function attachCollectors(page) {
  const log = { consoleErrors: [], pageErrors: [], failedRequests: [], slowRequests: [] }
  page.on('console', (msg) => { if (msg.type() === 'error') log.consoleErrors.push(msg.text().slice(0, 500)) })
  page.on('pageerror', (err) => log.pageErrors.push(String(err?.message || err).slice(0, 500)))
  page.on('requestfailed', (req) => {
    const why = req.failure()?.errorText || 'failed'
    if (!IGNORED_FAILURES.test(`${why} ${req.url()}`)) log.failedRequests.push(`${why} ${req.method()} ${req.url()}`)
  })
  page.on('response', (res) => {
    if (res.status() >= 400 && !IGNORED_FAILURES.test(res.url())) log.failedRequests.push(`${res.status()} ${res.request().method()} ${res.url()}`)
  })
  page.on('requestfinished', (req) => {
    const t = req.timing()
    if (t && t.responseEnd > LIMITS.requestMs) log.slowRequests.push({ url: req.url(), ms: Math.round(t.responseEnd) })
  })
  const mark = () => Object.fromEntries(Object.entries(log).map(([k, v]) => [k, v.length]))
  const since = (m) => Object.fromEntries(Object.entries(log).map(([k, v]) => [k, v.slice(m[k])]))
  return { log, mark, since }
}

export const test = base.extend({
  evidence: async ({ page }, use, testInfo) => {
    const testDir = path.join(evidenceRoot, slug(`${testInfo.project.name}-${testInfo.title}`, 100))
    fs.mkdirSync(testDir, { recursive: true })
    await page.addInitScript(VITALS_INIT_SCRIPT)
    // The "install this app" prompt (PWAInstallPrompt) appears after 3 s over the bottom-right corner and covers
    // buttons there; tests start with it dismissed, as the app records a dismissal.
    // Also unregister service workers so Playwright never lands on public/offline.html mid-run.
    // Second windows opened by a spec get the same through newWindow() (helpers/window.js).
    await page.addInitScript(prepareWindow)
    const collectors = attachCollectors(page)
    const steps = []

    const api = {
      runId,
      evidenceRoot,
      testDir,
      steps,
      collectors: collectors.log,

      /**
       * Run one user-visible step and record its evidence.
       * opts: { limitMs, a11y = true | 'advisory' (scanned and reported as warnings, not failing), screenshot = true,
       *         fullPage = true, allowConsole: RegExp[], allowRequests: RegExp[] (failures the step causes on purpose,
       *         e.g. a refused save — matched against "<status> <METHOD> <url>"), a11yExclude: string[],
       *         check: async () => string[]  extra problems found on the page (crash screen, sideways scroll, …),
       *         soft: true  record the problems and return instead of throwing (the crawler goes on to the next page;
       *                     call assertNoProblems() at the end) }
       */
      async step(name, fn, opts = {}) {
        const {
          limitMs = null,
          a11y = true,
          screenshot = true,
          // Crawl soft-steps write PNGs to disk for the readiness report; attaching every one to the
          // Playwright test (hundreds per role) bloats teardown and has failed long PM crawls after a green body.
          attach = true,
          fullPage = true,
          allowConsole = [],
          allowRequests = [],
          a11yExclude = [],
          check = null,
          soft = false,
        } = opts
        const mark = collectors.mark()
        await resetVitals(page)
        const started = Date.now()
        let error = null
        try {
          await fn()
        } catch (e) {
          error = e
        }
        const ms = Date.now() - started
        // Let late console errors / requests of this step arrive before they are attributed.
        await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {})
        const happened = collectors.since(mark)
        happened.consoleErrors = happened.consoleErrors.filter((t) => !allowConsole.some((re) => re.test(t)))
        happened.failedRequests = happened.failedRequests.filter((t) => !allowRequests.some((re) => re.test(t)))
        const vitals = await readVitals(page)
        const extra = check && !error ? await check().catch((e) => [`Page check failed: ${String(e.message || e).split('\n')[0]}`]) : []
        let a11yResult = null
        if (a11y && !error) a11yResult = await scanA11y(page, { exclude: a11yExclude }).catch((e) => ({ counts: {}, violations: [], blocking: [], error: String(e.message || e) }))

        const index = String(steps.length + 1).padStart(2, '0')
        let shot = null
        if (screenshot) {
          const file = path.join(testDir, `${index}-${slug(name)}-${error ? 'fail' : 'pass'}.png`)
          await page.screenshot({ path: file, fullPage }).then(() => { shot = path.relative(process.cwd(), file) }).catch(() => {})
          if (shot && attach) await testInfo.attach(`${index} ${name}`, { path: file, contentType: 'image/png' })
        }

        const record = {
          name,
          status: error ? 'fail' : 'pass',
          error: error ? String(error.message || error).split('\n')[0].slice(0, 300) : null,
          ms,
          limitMs,
          url: page.url(),
          screenshot: shot,
          ...happened,
          vitals,
          a11y: a11yResult && { counts: a11yResult.counts, blocking: a11yResult.blocking },
          a11yAdvisory: a11y === 'advisory',
          problems: extra || [],
        }
        steps.push(record)
        if (error && !soft) throw error
        const problems = stepProblems(record, { perfMode: perfMode() })
        record.blocking = problems.errors.length > 0
        if (soft) return record
        if (problems.errors.length) throw new Error(`Step "${name}" has problems:\n- ${problems.errors.join('\n- ')}`)
        return record
      },

      /** v1357 compatibility: a screenshot without checks. New specs use step(). */
      async stepScreenshot(name, status = 'pass') {
        const file = path.join(testDir, `${slug(name)}-${status}.png`)
        await page.screenshot({ path: file, fullPage: true })
        steps.push({ name, status: status === 'fail' ? 'fail' : 'pass', ms: null, screenshot: path.relative(process.cwd(), file), consoleErrors: [], pageErrors: [], failedRequests: [], slowRequests: [], vitals: {} })
        await testInfo.attach(slug(name), { path: file, contentType: 'image/png' })
        return file
      },

      /** After soft steps: fail the test, listing every page that had a blocking problem. */
      assertNoProblems() {
        // transientRetried steps were demoted to warnings (CDN / 5xx / auth-flap noise); do not fail the crawl on them.
        const bad = steps.filter((s) => !s.transientRetried && (s.blocking || s.status === 'fail'))
        if (bad.length) throw new Error(`${bad.length} of ${steps.length} step(s) had problems (see the readiness report):\n- ${bad.slice(0, 30).map((s) => s.name).join('\n- ')}`)
      },

      assertNoPageErrors() {
        if (collectors.log.pageErrors.length) throw new Error(`Uncaught page error(s):\n${collectors.log.pageErrors.join('\n')}`)
      },
    }

    await use(api)

    const record = { project: testInfo.project.name, title: testInfo.title, file: path.relative(process.cwd(), testInfo.file), steps }
    fs.writeFileSync(path.join(testDir, 'record.json'), JSON.stringify(record, null, 2), 'utf8')
    await testInfo.attach('readiness-record', { body: JSON.stringify(record), contentType: 'application/json' })
  },
})

export { expect } from '@playwright/test'
export { evidenceRoot, runId }
