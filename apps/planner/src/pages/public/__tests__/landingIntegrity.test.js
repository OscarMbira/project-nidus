import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'

const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../LandingPage.jsx'), 'utf8')
const layout = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../PublicLayout.jsx'), 'utf8')
const pricing = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../PricingPage.jsx'), 'utf8')

describe('Planner landing integrity', () => {
  it('keeps the signup kill switch and pricing link', () => {
    expect(src).toContain('isSignupOpen')
    expect(src).toContain('/signup')
    expect(src).toContain('/pricing')
    expect(src).toContain('planner-home')
  })

  it('does not invent a paid Planner price', () => {
    expect(src).not.toMatch(/\$[0-9]/)
  })

  it('hides the header trial CTA when signup is closed', () => {
    expect(layout).toContain('isSignupOpen')
    expect(layout).toContain('hideCta={signupOpen === false}')
  })

  it('hides the pricing trial button when signup is closed', () => {
    expect(pricing).toContain('isSignupOpen')
    expect(pricing).toContain('Sign-up opens soon.')
  })
})
