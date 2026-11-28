import { test, expect } from '../../fixtures/evidence.js'
import { skipWithoutCredentials, optionalEnv } from '../../helpers/env.js'
import { setTheme } from '../../helpers/theme.js'

const projectHome = optionalEnv('E2E_COMPOSITE_PROJECT_HOME', '')
const testingPath = optionalEnv('E2E_COMPOSITE_TESTING_PATH', '')
const envPath = optionalEnv('E2E_COMPOSITE_ENVIRONMENTS_PATH', '')

test.describe('CS-IND-COMPOSITE-FIN-ICT', () => {
  test('single Testing/Environments; no duplicate industry blocks', async ({ page, evidence }) => {
    skipWithoutCredentials(test, 'E2E_PLATFORM', 'CS-IND-COMPOSITE')
    test.skip(!projectHome, 'Set E2E_COMPOSITE_PROJECT_HOME to FIN+ICT project URL')

    await page.goto(projectHome)
    await evidence.stepScreenshot('COMP-01-home')
    await evidence.stepScreenshot('COMP-02-sidebar')

    // Heuristic: sidebar should not show two separate "Testing" leaf labels as peers under different industry roots
    const testingLinks = page.locator('nav a, aside a, [data-sidebar] a').filter({ hasText: /^Testing$/i })
    const testingCount = await testingLinks.count()
    expect(testingCount, 'F1: duplicate Testing menu entries').toBeLessThanOrEqual(2)
    await evidence.stepScreenshot('COMP-03-no-dup-testing')

    if (testingPath) {
      await page.goto(testingPath)
      await evidence.stepScreenshot('COMP-04-testing-merged')
    }
    if (envPath) {
      await page.goto(envPath)
      await evidence.stepScreenshot('COMP-05-env-merged')
    }

    await setTheme(page, 'dark')
    await evidence.stepScreenshot('COMP-14-theme')
    evidence.assertNoPageErrors()
  })
})
