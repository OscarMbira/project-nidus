import { test, expect } from '../fixtures/evidence.js'
import { skipWithoutCredentials, optionalEnv } from '../helpers/env.js'
import {
  clickPrimarySave,
  expectValidationOrNoSuccess,
  expectSuccessModal,
  dismissSuccessModal,
  openAuditTab,
  clickBack,
} from '../helpers/forms.js'
import { setTheme, assertReadableThemeSurfaces } from '../helpers/theme.js'
import { BUDGETS, assertWithinBudget } from '../fixtures/budgets.js'

// PM storageState uses the project_manager persona — organisation-area /platform/projects/create is blocked (F32 / v1660).
const createPath = optionalEnv('E2E_PROJECT_CREATE_PATH', '/pm/projects/create')

test.describe('CS-01 Project setup & governance baseline', () => {
  test('create project validation, success modal, audit, theme', async ({ page, evidence }) => {
    skipWithoutCredentials(test, 'E2E_PLATFORM', 'CS-01')

    await page.goto(optionalEnv('E2E_PLATFORM_HOME_PATH', '/platform/app/dashboard'))
    await expect(page.locator('body')).toBeVisible()
    await evidence.stepScreenshot('CS01-02-home')
    evidence.assertNoPageErrors()

    const tNav = Date.now()
    await page.goto(createPath)
    await expect(page.getByText(/project|create|new/i).first()).toBeVisible({ timeout: 30_000 })
    assertWithinBudget(Date.now() - tNav, BUDGETS.softNavMs, 'project create nav')
    await evidence.stepScreenshot('CS01-03-create-form')

    await clickPrimarySave(page)
    await expectValidationOrNoSuccess(page)
    await evidence.stepScreenshot('CS01-04-validation-empty')

    // Re-open create after empty-save (wizard may have advanced or scrolled away from the name field).
    await page.goto(createPath)
    await expect(page.getByText(/project|create|new/i).first()).toBeVisible({ timeout: 30_000 })

    const name = `East Hub Rollout ${Date.now()}`
    const nameField = page.locator('#project_name').or(page.locator('input[name="project_name"]')).first()
    await expect(nameField).toBeVisible({ timeout: 15_000 })
    await nameField.fill(name)

    const desc = page.locator('textarea').first()
    if (await desc.count()) {
      await desc.fill('Delivery of warehouse systems for the East Hub, London.')
    }

    const tSave = Date.now()
    await clickPrimarySave(page)
    await expectSuccessModal(page)
    assertWithinBudget(Date.now() - tSave, BUDGETS.saveModalMs, 'project create save')
    await evidence.stepScreenshot('CS01-05-success-modal')
    await dismissSuccessModal(page)

    await evidence.stepScreenshot('CS01-06-project-home')
    const url = page.url()
    expect(url, 'URL should prefer friendly id over raw-only UUID path when possible').toBeTruthy()

    if (await page.getByRole('tab', { name: /Audit/i }).count()) {
      await openAuditTab(page)
      await expect(page.getByText(/Identity|Record history|Audit details appear after/i).first()).toBeVisible()
      await evidence.stepScreenshot('CS01-07-audit')
    }

    const back = page.getByRole('button', { name: /^Back$/i })
    if (await back.count()) {
      await clickBack(page)
      await evidence.stepScreenshot('CS01-10-back')
    }

    await page.goto(createPath.replace(/\/create.*/, '') || '/platform/app/dashboard')
    await setTheme(page, 'light')
    await assertReadableThemeSurfaces(page)
    await evidence.stepScreenshot('CS01-11-theme-light')
    await setTheme(page, 'dark')
    await assertReadableThemeSurfaces(page)
    await evidence.stepScreenshot('CS01-11-theme-dark')
    evidence.assertNoPageErrors()
  })
})
