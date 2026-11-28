/**
 * Sign in through the real sign-in page (v1360 S2).
 * The app keeps the Supabase session in sessionStorage (signed out when the browser closes), which Playwright's
 * saved storage state does not carry, so each test signs in itself.
 */
import { expect } from '@playwright/test'
import { passwordFor } from '../setup/provision-lib.mjs'
import { PERSONAS } from '../setup/personas.js'

export async function signInAs(page, personaKey, { path = '/platform/login', button = /Sign in to Platform/i } = {}) {
  const persona = PERSONAS[personaKey]
  if (!persona) throw new Error(`Unknown persona ${personaKey}`)
  await page.goto(path)
  await page.locator('#email').fill(persona.email)
  await page.locator('#password').fill(passwordFor(persona.email))
  await page.getByRole('button', { name: button }).click()
  await expect(page, `${personaKey} signs in`).not.toHaveURL(/\/login/i, { timeout: 45_000 })
  await expect(page.locator('aside[aria-label="Sidebar navigation"]'), `${personaKey} sees the app sidebar`).toBeVisible({ timeout: 45_000 })
  // Let the landing page finish its requests before the test navigates on (navigating mid-request reports
  // 'Failed to fetch' that a person would never see).
  await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {})
}
