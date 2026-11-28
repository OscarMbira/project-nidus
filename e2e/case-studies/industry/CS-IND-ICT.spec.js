import { test, expect } from '../../fixtures/evidence.js'
import { skipWithoutCredentials, optionalEnv } from '../../helpers/env.js'
import { setTheme, assertReadableThemeSurfaces } from '../../helpers/theme.js'
import { clickPrimarySave, expectValidationOrNoSuccess, expectSuccessModal, dismissSuccessModal } from '../../helpers/forms.js'

const projectHome = optionalEnv('E2E_ICT_PROJECT_HOME', '')
const requirements = optionalEnv('E2E_ICT_REQUIREMENTS_PATH', '')
const environments = optionalEnv('E2E_ICT_ENVIRONMENTS_PATH', '')
const defects = optionalEnv('E2E_ICT_DEFECTS_PATH', '')
const readiness = optionalEnv('E2E_ICT_READINESS_PATH', '')

test.describe('CS-IND-ICT Information Technology', () => {
  test('requirements, environments, defects, readiness smokes', async ({ page, evidence }) => {
    skipWithoutCredentials(test, 'E2E_PLATFORM', 'CS-IND-ICT')
    test.skip(!projectHome, 'Set E2E_ICT_PROJECT_HOME to an ICT-tagged project URL')

    await page.goto(projectHome)
    await evidence.stepScreenshot('ICT-01-home')
    await evidence.stepScreenshot('ICT-02-sidebar')

    if (requirements) {
      await page.goto(requirements)
      await evidence.stepScreenshot('ICT-04-req-list')
      const create = page.getByRole('link', { name: /create|new|add/i }).or(page.getByRole('button', { name: /create|new|add/i }))
      if (await create.count()) {
        await create.first().click()
        await clickPrimarySave(page)
        await expectValidationOrNoSuccess(page)
        await evidence.stepScreenshot('ICT-05-req-validation')
        const title = page.locator('#title, input[name="title"]').first()
        if (await title.count()) {
          await title.fill(`Users can reset password via email link ${Date.now()}`)
          await clickPrimarySave(page)
          if (await page.getByRole('dialog').isVisible().catch(() => false)) {
            await expectSuccessModal(page)
            await evidence.stepScreenshot('ICT-06-req-created')
            await dismissSuccessModal(page)
          }
        }
      }
    }
    if (environments) {
      await page.goto(environments)
      await evidence.stepScreenshot('ICT-08-environments')
    }
    if (defects) {
      await page.goto(defects)
      await evidence.stepScreenshot('ICT-11-defect-crud')
    }
    if (readiness) {
      await page.goto(readiness)
      await evidence.stepScreenshot('ICT-14-readiness')
    }

    await setTheme(page, 'dark')
    await assertReadableThemeSurfaces(page)
    await evidence.stepScreenshot('ICT-15-theme')
    evidence.assertNoPageErrors()
  })
})
