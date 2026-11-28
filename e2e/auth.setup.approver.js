import { test as setup, expect } from '@playwright/test'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { fillLogin, submitPlatformLogin } from './helpers/forms.js'
import { LOGIN_PATHS, hasCredentials } from './helpers/env.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const authFile = path.join(__dirname, '.auth', 'approver.json')

setup('authenticate approver user', async ({ page }) => {
  setup.skip(!hasCredentials('E2E_APPROVER'), 'E2E_APPROVER_USER / E2E_APPROVER_PASSWORD required')
  const email = process.env.E2E_APPROVER_USER
  const password = process.env.E2E_APPROVER_PASSWORD

  await page.goto(LOGIN_PATHS.platform)
  await fillLogin(page, email, password)
  await submitPlatformLogin(page)
  await expect(page).not.toHaveURL(/\/login/i, { timeout: 45_000 })
  await page.context().storageState({ path: authFile })
})
