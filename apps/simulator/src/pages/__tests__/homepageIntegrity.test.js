// v1364 S0 — Simulator homepage must not ship invented proof, stale prices, or a looping CTA.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'

const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../SimulatorHomepage.jsx'), 'utf8')

describe('Simulator homepage integrity', () => {
  it('does not contain invented proof, stale prices, or internal version labels', () => {
    for (const banned of ['50K+', '95%', 'Sarah Johnson', 'Michael Chen', 'Emma Williams', 'TechCorp', '$29', 'v505', 'Now | Project Management Simulator included']) {
      expect(src, banned).not.toContain(banned)
    }
  })

  it('sends the primary start action to register, not /simulator', () => {
    expect(src).toContain('/simulator/register')
    expect(src).not.toMatch(/to=["']\/simulator["']/)
  })

  it('sends Watch how it works to the public tutorial page', () => {
    expect(src).toContain('/simulator/tutorial')
  })
})
