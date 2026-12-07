import { test as setup } from '@playwright/test'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { LOGIN_PATHS, credentials, hasCredentials } from './helpers/env.js'
import { loginForStorageState } from './helpers/authSetupLogin.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const authFile = path.join(__dirname, '.auth', 'platform.json')

setup('authenticate platform user', async ({ page }) => {
  setup.skip(!hasCredentials('E2E_PLATFORM'), 'E2E_PLATFORM_USER / E2E_PLATFORM_PASSWORD required')
  const { email, password } = credentials('E2E_PLATFORM')
  setup.setTimeout(8 * 60_000)

  await loginForStorageState(page, { path: LOGIN_PATHS.platform, email, password, kind: 'platform' })
  await page.context().storageState({ path: authFile })
})
