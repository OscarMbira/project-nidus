import { test as setup, expect } from '@playwright/test'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { fillLogin } from './helpers/forms.js'
import { LOGIN_PATHS, hasCredentials } from './helpers/env.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const authFile = path.join(__dirname, '.auth', 'planner.json')

setup('authenticate planner user', async ({ page }) => {
  const hasPlanner = hasCredentials('E2E_PLANNER')
  const hasPlatform = hasCredentials('E2E_PLATFORM')
  setup.skip(!hasPlanner && !hasPlatform, 'E2E_PLANNER_* or E2E_PLATFORM_* required')

  const email = process.env.E2E_PLANNER_USER || process.env.E2E_PLATFORM_USER
  const password = process.env.E2E_PLANNER_PASSWORD || process.env.E2E_PLATFORM_PASSWORD

  await page.goto(LOGIN_PATHS.planner)
  await fillLogin(page, email, password)
  await page.getByRole('button', { name: /Sign in/i }).first().click()
  await expect(page).not.toHaveURL(/\/login/i, { timeout: 45_000 })
  await page.context().storageState({ path: authFile })
})
