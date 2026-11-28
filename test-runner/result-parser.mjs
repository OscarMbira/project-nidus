/**
 * Map Playwright JSON reporter output to a Testing Centre–compatible summary.
 * @param {object|null} resultsJson
 */
export function parsePlaywrightResults(resultsJson) {
  if (!resultsJson) {
    return {
      status: 'error',
      total: 0,
      passed: 0,
      failed: 0,
      skipped: 0,
      tests: [],
      failureSummary: 'No Playwright JSON results found',
    }
  }

  const tests = []
  let passed = 0
  let failed = 0
  let skipped = 0

  const suites = resultsJson.suites || []
  const walk = (suite) => {
    for (const s of suite.suites || []) walk(s)
    for (const spec of suite.specs || []) {
      for (const t of spec.tests || []) {
        const result = (t.results || [])[0] || {}
        const status = result.status || t.status || 'unknown'
        if (status === 'passed' || status === 'expected') passed += 1
        else if (status === 'skipped') skipped += 1
        else failed += 1
        tests.push({
          title: spec.title,
          status,
          durationMs: result.duration || 0,
          error: result.error?.message || null,
        })
      }
    }
  }
  for (const s of suites) walk(s)

  const status = failed > 0 ? 'failed' : passed > 0 ? 'passed' : skipped > 0 ? 'skipped' : 'error'
  return {
    status,
    total: tests.length,
    passed,
    failed,
    skipped,
    tests,
    failureSummary: tests
      .filter((t) => t.status !== 'passed' && t.status !== 'expected' && t.status !== 'skipped')
      .map((t) => `${t.title}: ${t.error || t.status}`)
      .join('\n')
      .slice(0, 2000),
  }
}
