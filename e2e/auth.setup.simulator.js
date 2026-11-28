import { test as setup, expect } from '@playwright/test'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { fillLogin, submitSimulatorLogin } from './helpers/forms.js'
import { LOGIN_PATHS, hasCredentials } from './helpers/env.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const authFile = path.join(__dirname, '.auth', 'simulator.json')

setup('authenticate simulator user', async ({ page }) => {
  setup.skip(!hasCredentials('E2E_SIM'), 'E2E_SIM_USER / E2E_SIM_PASSWORD required')
  const email = process.env.E2E_SIM_USER
  const password = process.env.E2E_SIM_PASSWORD

  await page.goto(LOGIN_PATHS.simulator)
  await fillLogin(page, email, password)
  await submitSimulatorLogin(page)
  await expect(page).not.toHaveURL(/\/login/i, { timeout: 45_000 })
  await page.context().storageState({ path: authFile })
})
