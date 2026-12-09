/**
 * Sign in through the real sign-in page (v1360 S2).
 * The app keeps the Supabase session in sessionStorage (signed out when the browser closes), which Playwright's
 * saved storage state does not carry, so each test signs in itself.
 */
import { expect } from '@playwright/test'
import { passwordFor } from '../setup/provision-lib.mjs'
import { PERSONAS } from '../setup/personas.js'

export async function signInAs(page, personaKey, {
  path = '/platform/login',
  button = /Sign in to Platform/i,
  requireSidebar = true,
} = {}) {
  const persona = PERSONAS[personaKey]
  if (!persona) throw new Error(`Unknown persona ${personaKey}`)

  const attempt = async () => {
    await page.goto(path)
    const email = page
      .locator('#email, input[name="email"], input[type="email"], input[autocomplete="email"]')
      .first()
    const password = page
      .locator('#password, input[name="password"], input[type="password"], input[autocomplete="current-password"]')
      .first()
    await email.waitFor({ state: 'visible', timeout: 30_000 })
    await email.fill(persona.email)
    await password.fill(passwordFor(persona.email))
    try {
      await page.getByRole('button', { name: button }).click()
    } catch (err) {
      // Already signed in (a retry in the same page): the login page sends the person on to the app, so the
      // button is gone. Carry on with the checks below; still on /login means a real failure (v1360 F80).
      if (/\/login/i.test(new URL(page.url()).pathname)) throw err
    }
    // Auth gateway 504s under load need longer than the old 45s (see AuthRetryableFetchError).
    await expect(page, `${personaKey} signs in`).not.toHaveURL(/\/login/i, { timeout: 90_000 })
    if (requireSidebar) {
      await expect(
        page.locator('aside[aria-label="Sidebar navigation"], aside, nav').first(),
        `${personaKey} sees the app chrome`,
      ).toBeVisible({ timeout: 45_000 })
    }
    // Let the landing page finish its requests before the test navigates on (navigating mid-request reports
    // 'Failed to fetch' that a person would never see).
    await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {})
  }

  try {
    await attempt()
  } catch (firstErr) {
    // After a long prior crawl / Auth 504 the API can still be recovering — cool-down retries.
    let last = firstErr
    for (const waitMs of [12_000, 24_000]) {
      await page.waitForTimeout(waitMs)
      try {
        await attempt()
        return
      } catch (err) {
        last = err
      }
    }
    throw last
  }
}

/**
 * Admin app sign-in (email + password, then the authenticator code). The code step appears only after the password
 * is checked, so wait for either the code field or leaving /login — checking once straight after Continue raced it
 * (v1360 S10: PS05-12 timed out while the code field was still loading).
 */
export async function signInAdminApp(page, { url, user, password, secret }) {
  await page.goto(`${url}/login`)
  await page.locator('#fh-admin-sign-in-email, #email, input[type="email"]').first().fill(user)
  await page.locator('#fh-admin-sign-in-password, #password, input[type="password"]').first().fill(password)
  await page.getByRole('button', { name: /Sign in|Log in|Continue/i }).first().click()
  const code = page.locator('#fh-admin-sign-in-authentication-code, input[autocomplete="one-time-code"]').first()
  const deadline = Date.now() + 45_000
  while (Date.now() < deadline) {
    if (!/\/login\b/i.test(new URL(page.url()).pathname)) return
    if (await code.isVisible().catch(() => false)) {
      const { generateTotp } = await import('./totp.js')
      await code.fill(generateTotp(secret))
      await page.getByRole('button', { name: /Verify|Continue|Sign in|Submit/i }).first().click()
      break
    }
    await page.waitForTimeout(500)
  }
  await expect(page, 'Admin sign-in leaves /login').not.toHaveURL(/\/login\b/i, { timeout: 45_000 })
}
