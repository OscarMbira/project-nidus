import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { parsePlaywrightResults } from '../result-parser.mjs'

describe('parsePlaywrightResults', () => {
  it('handles null', () => {
    const r = parsePlaywrightResults(null)
    assert.equal(r.status, 'error')
    assert.equal(r.total, 0)
  })

  it('counts passed and failed', () => {
    const r = parsePlaywrightResults({
      suites: [
        {
          suites: [],
          specs: [
            {
              title: 'ok',
              tests: [{ results: [{ status: 'passed', duration: 10 }] }],
            },
            {
              title: 'bad',
              tests: [{ results: [{ status: 'failed', duration: 5, error: { message: 'boom' } }] }],
            },
          ],
        },
      ],
    })
    assert.equal(r.passed, 1)
    assert.equal(r.failed, 1)
    assert.equal(r.status, 'failed')
    assert.match(r.failureSummary, /boom/)
  })
})
