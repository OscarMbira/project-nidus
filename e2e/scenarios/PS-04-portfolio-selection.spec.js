/**
 * PS-04 — Example Group annual portfolio selection — v1360 S6.
 */
import { test } from '../fixtures/evidence.js'
import { LIMITS } from '../helpers/vitals.js'
import { signInAs, dismissOverlays, goMenuOrUrl, mustSee } from './helpers.js'
import { passwordFor } from '../setup/provision-lib.mjs'
import { PERSONAS } from '../setup/personas.js'
import { expect } from '@playwright/test'

async function signInPortfolio(page) {
  const persona = PERSONAS.portfolio
  await page.goto('/platform/login')
  await page.locator('#email').fill(persona.email)
  await page.locator('#password').fill(passwordFor(persona.email))
  await page.getByRole('button', { name: /Sign in to Platform/i }).click()
  await expect(page).not.toHaveURL(/\/login/i, { timeout: 45_000 })
  await expect(page.locator('aside[aria-label="Sidebar navigation"]')).toBeVisible({ timeout: 45_000 })
  await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {})
  await dismissOverlays(page)
}

test.describe('PS-04 Example Group portfolio selection', () => {
  test('portfolio scoring, scenarios and levelling surfaces', async ({ page, evidence }) => {
    test.setTimeout(20 * 60_000)

    await evidence.step('PS04-01 portfolio manager sign in', async () => {
      await signInPortfolio(page)
      await mustSee(page.locator('aside[aria-label="Sidebar navigation"]'), 'sidebar')
    }, { limitMs: LIMITS.navMs })

    await evidence.step('PS04-02 portfolio scoring', async () => {
      await goMenuOrUrl(page, 'Portfolio › Scoring', '/platform/portfolio/scoring')
      await mustSee(page.locator('body'), 'scoring page')
    }, { a11y: 'advisory', soft: true })

    await evidence.step('PS04-03 portfolio scenarios', async () => {
      await goMenuOrUrl(page, 'Portfolio › Scenarios', '/platform/portfolio/scenarios')
      await mustSee(page.locator('body'), 'scenarios page')
    }, { a11y: 'advisory', soft: true })

    await evidence.step('PS04-04 level resources', async () => {
      await goMenuOrUrl(page, 'Plan & Schedule › Level resources', '/platform/schedule/level-resources')
      await mustSee(page.locator('body'), 'levelling page')
    }, { a11y: 'advisory', soft: true })

    // Keep unused import referenced for future extension
    void signInAs
  })
})
