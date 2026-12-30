import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'

const page = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../SimulatorTutorialPage.jsx'), 'utf8')
const routes = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../routes/publicRoutes.jsx'), 'utf8')

describe('Simulator tutorial page', () => {
  it('is a public route and starts practice at register', () => {
    expect(routes).toContain('path="/simulator/tutorial"')
    expect(page).toContain('/simulator/register')
    expect(page).not.toMatch(/to=["']\/simulator["']/)
  })
})
