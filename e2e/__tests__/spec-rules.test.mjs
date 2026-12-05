// v1360 S10: rules every gate spec must follow, checked on the spec source (no browser needed).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const E2E = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function specFiles(dir = E2E) {
  const out = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '__tests__') continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...specFiles(full))
    else if (/\.spec\.js$/.test(entry.name)) out.push(full)
  }
  return out
}

test('a spec with soft steps fails the test at the end (assertNoProblems)', () => {
  // Soft steps record a failure and carry on; without assertNoProblems() the test passes with failed steps
  // (2026-12-02 gate: PS-01 7 failed steps and PS-05 2 were reported as passed — G1).
  const offenders = specFiles()
    .filter((f) => /soft:\s*true/.test(fs.readFileSync(f, 'utf8')))
    .filter((f) => !/\.assertNoProblems\(\)/.test(fs.readFileSync(f, 'utf8')))
    .map((f) => path.relative(E2E, f))
  assert.deepEqual(offenders, [], `soft steps without assertNoProblems(): ${offenders.join(', ')}`)
})

test('scenario steps do not count "the page has a body" as a check', () => {
  // mustSee(page.locator('body')) passes on any page, error screens included (G3).
  const offenders = specFiles(path.join(E2E, 'scenarios'))
    .filter((f) => /mustSee\(\s*\w+\.locator\(\s*['"]body['"]\s*\)/.test(fs.readFileSync(f, 'utf8')))
    .map((f) => path.relative(E2E, f))
  assert.deepEqual(offenders, [], `body-only checks in: ${offenders.join(', ')}`)
})

test('every gate spec and helper parses', async () => {
  // A broken regex in PS-04 (2026-12-04) made the runner report "No tests found" instead of a failure.
  const { execFileSync } = await import('node:child_process')
  const files = [...specFiles(), ...fs.readdirSync(path.join(E2E, 'scenarios')).filter((f) => f.endsWith('.js')).map((f) => path.join(E2E, 'scenarios', f))]
  const broken = []
  for (const f of new Set(files)) {
    try {
      execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' })
    } catch (e) {
      broken.push(`${path.relative(E2E, f)}: ${String(e.stderr).split('\n').find((l) => /Error/.test(l)) || 'syntax error'}`)
    }
  }
  assert.deepEqual(broken, [], broken.join('\n'))
})
