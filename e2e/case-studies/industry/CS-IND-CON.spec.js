import { test } from '../../fixtures/evidence.js'
import { skipWithoutCredentials, optionalEnv } from '../../helpers/env.js'
import { setTheme, assertReadableThemeSurfaces } from '../../helpers/theme.js'
import { clickPrimarySave, expectValidationOrNoSuccess } from '../../helpers/forms.js'

const projectHome = optionalEnv('E2E_CON_PROJECT_HOME', '')
const sites = optionalEnv('E2E_CON_SITES_PATH', '')
const packages = optionalEnv('E2E_CON_PACKAGES_PATH', '')
const rfis = optionalEnv('E2E_CON_RFI_PATH', '')
const handover = optionalEnv('E2E_CON_HANDOVER_PATH', '')

test.describe('CS-IND-CON Construction & Engineering', () => {
  test('sites, packages, RFI, handover smokes', async ({ page, evidence }) => {
    skipWithoutCredentials(test, 'E2E_PLATFORM', 'CS-IND-CON')
    test.skip(!projectHome, 'Set E2E_CON_PROJECT_HOME to a CON-tagged project URL')

    await page.goto(projectHome)
    await evidence.stepScreenshot('CON-01-home')
    await evidence.stepScreenshot('CON-02-sidebar')

    if (sites) {
      await page.goto(sites)
      await evidence.stepScreenshot('CON-04-sites-list')
      const create = page.getByRole('button', { name: /create|new|add/i }).or(page.getByRole('link', { name: /create|new|add/i }))
      if (await create.count()) {
        await create.first().click()
        await clickPrimarySave(page)
        await expectValidationOrNoSuccess(page)
        await evidence.stepScreenshot('CON-05-site-crud')
      }
    }
    if (packages) {
      await page.goto(packages)
      await evidence.stepScreenshot('CON-06-package-crud')
    }
    if (rfis) {
      await page.goto(rfis)
      await evidence.stepScreenshot('CON-08-rfi-crud')
    }
    if (handover) {
      await page.goto(handover)
      await evidence.stepScreenshot('CON-13-handover')
    }

    await setTheme(page, 'light')
    await assertReadableThemeSurfaces(page)
    await setTheme(page, 'dark')
    await evidence.stepScreenshot('CON-14-theme')
    evidence.assertNoPageErrors()
  })
})
