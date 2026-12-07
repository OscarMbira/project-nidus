import { test as setup } from '@playwright/test'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { LOGIN_PATHS, credentials, hasCredentials } from './helpers/env.js'
import { loginForStorageState } from './helpers/authSetupLogin.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const authFile = path.join(__dirname, '.auth', 'planner.json')

setup('authenticate planner user', async ({ page }) => {
  const hasPlanner = hasCredentials('E2E_PLANNER')
  const hasPlatform = hasCredentials('E2E_PLATFORM')
  setup.skip(!hasPlanner && !hasPlatform, 'E2E_PLANNER_* or E2E_PLATFORM_* required')
  setup.setTimeout(8 * 60_000)

  const { email, password } = hasCredentials('E2E_PLANNER') ? credentials('E2E_PLANNER') : credentials('E2E_PLATFORM')

  await loginForStorageState(page, { path: LOGIN_PATHS.planner, email, password, kind: 'planner' })
  await page.context().storageState({ path: authFile })
})
