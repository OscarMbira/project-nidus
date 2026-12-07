/**
 * Auth storage-state setups: Supabase Auth can return 504 under load after a long
 * provision/reset. Retry the real login form a few times with cool-downs so a
 * temporary gateway timeout does not fail the whole gate before crawls start.
 */
import { expect } from '@playwright/test'
import { fillLogin, submitPlatformLogin, submitSimulatorLogin } from './forms.js'

async function attemptLogin(page, { path, email, password, submit }) {
  await page.goto(path)
  await fillLogin(page, email, password)
  await submit(page)
  await expect(page).not.toHaveURL(/\/login/i, { timeout: 90_000 })
}

export async function loginForStorageState(page, {
  path,
  email,
  password,
  kind = 'platform', // platform | simulator | planner
  attempts = 4,
}) {
  const submit =
    kind === 'simulator'
      ? submitSimulatorLogin
      : kind === 'planner'
        ? async (p) => {
            await p.getByRole('button', { name: /Sign in/i }).first().click()
          }
        : submitPlatformLogin

  let lastErr
  for (let i = 1; i <= attempts; i += 1) {
    try {
      await attemptLogin(page, { path, email, password, submit })
      return
    } catch (err) {
      lastErr = err
      if (i === attempts) break
      // Cool down for Auth gateway 504 / AuthRetryableFetchError.
      await page.waitForTimeout(12_000 * i)
    }
  }
  throw lastErr
}
