import { test as setup } from '@playwright/test'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { LOGIN_PATHS, credentials, hasCredentials } from './helpers/env.js'
import { loginForStorageState } from './helpers/authSetupLogin.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const authFile = path.join(__dirname, '.auth', 'simulator.json')

setup('authenticate simulator user', async ({ page }) => {
  setup.skip(!hasCredentials('E2E_SIM'), 'E2E_SIM_USER / E2E_SIM_PASSWORD required')
  const { email, password } = credentials('E2E_SIM')
  setup.setTimeout(8 * 60_000)

  await loginForStorageState(page, { path: LOGIN_PATHS.simulator, email, password, kind: 'simulator' })
  await page.context().storageState({ path: authFile })
})
