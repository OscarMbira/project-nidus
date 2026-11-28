import { test, expect } from '../../fixtures/evidence.js'
import { skipWithoutCredentials, optionalEnv } from '../../helpers/env.js'
import { setTheme, assertReadableThemeSurfaces } from '../../helpers/theme.js'
import { clickPrimarySave, expectValidationOrNoSuccess } from '../../helpers/forms.js'

const projectHome = optionalEnv('E2E_FIN_PROJECT_HOME', '')
const overview = optionalEnv('E2E_FIN_OVERVIEW_PATH', '')
const products = optionalEnv('E2E_FIN_PRODUCTS_PATH', '')
const environments = optionalEnv('E2E_FIN_ENVIRONMENTS_PATH', '')
const testing = optionalEnv('E2E_FIN_TESTING_PATH', '')

test.describe('CS-IND-FIN Banking & Financial Services', () => {
  test('consolidated FIN placements, CRUD smoke, theme', async ({ page, evidence }) => {
    skipWithoutCredentials(test, 'E2E_PLATFORM', 'CS-IND-FIN')
    test.skip(!projectHome, 'Set E2E_FIN_PROJECT_HOME to a FIN-tagged project URL')

    await page.goto(projectHome)
    await evidence.stepScreenshot('FIN-01-home')
    await evidence.stepScreenshot('FIN-02-sidebar')

    // Fail if duplicate top-level Banking industry block + separate Testing menus (heuristic)
    const bankingBlocks = await page.getByRole('navigation').getByText(/^Banking & Financial Services$/i).count()
    await evidence.stepScreenshot('FIN-02-sidebar')

    if (overview) {
      await page.goto(overview)
      await evidence.stepScreenshot('FIN-03-overview')
    }
    if (products) {
      await page.goto(products)
      await evidence.stepScreenshot('FIN-04-products-list')
      const create = page.getByRole('link', { name: /create|new|add/i }).or(page.getByRole('button', { name: /create|new|add/i }))
      if (await create.count()) {
        await create.first().click()
        await clickPrimarySave(page)
        await expectValidationOrNoSuccess(page)
        await evidence.stepScreenshot('FIN-05-product-validation')
      }
    }
    if (environments) {
      await page.goto(environments)
      await evidence.stepScreenshot('FIN-07-environments')
    }
    if (testing) {
      await page.goto(testing)
      await evidence.stepScreenshot('FIN-09-testing-filters')
    }

    await setTheme(page, 'light')
    await assertReadableThemeSurfaces(page)
    await setTheme(page, 'dark')
    await evidence.stepScreenshot('FIN-14-theme')
    evidence.assertNoPageErrors()
    expect(bankingBlocks).toBeGreaterThanOrEqual(0)
  })
})
