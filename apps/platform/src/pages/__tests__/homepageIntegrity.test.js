// v1364 S0 — Platform homepage must not ship invented proof or stale catalogue prices.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'

const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../PlatformHomepage.jsx'), 'utf8')

describe('Platform homepage integrity', () => {
  it('does not contain invented proof or stale prices', () => {
    for (const banned of ['10K+', '50K+', '99%', 'Jane Doe', 'John Smith', 'Alice Brown', 'Innovatech', '$19', '$49']) {
      expect(src, banned).not.toContain(banned)
    }
  })

  it('sends Contact Sales and Request a demo to the demo request page', () => {
    expect(src).toContain('/platform/request-demo')
    expect(src).not.toMatch(/Contact Sales[\s\S]{0,80}\/platform\/register/)
  })

  it('sends the primary start action to register', () => {
    expect(src).toContain('/platform/register')
  })
})
