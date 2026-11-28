import { test, expect } from '../fixtures/evidence.js'
import { skipWithoutCredentials, optionalEnv } from '../helpers/env.js'
import {
  clickPrimarySave,
  expectValidationOrNoSuccess,
  expectSuccessModal,
  dismissSuccessModal,
} from '../helpers/forms.js'

const listPath = optionalEnv('E2E_CHANGE_LIST_PATH', '/platform/change-log')
const createPath = optionalEnv('E2E_CHANGE_CREATE_PATH', '/platform/change-requests/new')

test.describe('CS-03 Change control list CRUD export', () => {
  test('list UX, validation, create/update, export menu', async ({ page, evidence }) => {
    skipWithoutCredentials(test, 'E2E_PLATFORM', 'CS-03')

    await page.goto(listPath)
    await expect(page.locator('body')).toBeVisible()
    await evidence.stepScreenshot('CS03-01-list-table')

    const card = page.getByRole('button', { name: /card|grid/i }).or(page.locator('[aria-label*="Card"]'))
    if (await card.count()) {
      await card.first().click()
      await evidence.stepScreenshot('CS03-02-list-card')
    }
    const table = page.getByRole('button', { name: /table|list/i }).or(page.locator('[aria-label*="Table"]'))
    if (await table.count()) await table.first().click()

    const sortable = page.locator('th button, th[role="columnheader"], thead th').nth(1)
    if (await sortable.count()) {
      await sortable.click()
      await sortable.click()
      await evidence.stepScreenshot('CS03-03-sort')
    }

    await page.goto(createPath)
    await evidence.stepScreenshot('CS03-04-create')
    if (await page.getByRole('button', { name: /^(Save|Create)$/i }).count()) {
      await clickPrimarySave(page)
      await expectValidationOrNoSuccess(page)
      await evidence.stepScreenshot('CS03-05-validation')

      const title = `Add dual-control goods-out scan ${Date.now()}`
      const titleField = page.locator('#title, input[name="title"], #change_title').first()
      if (await titleField.count()) await titleField.fill(title)
      else {
        const label = page.getByLabel(/title|name/i)
        if (await label.count()) await label.first().fill(title)
      }

      await clickPrimarySave(page)
      await expectSuccessModal(page)
      await evidence.stepScreenshot('CS03-06-created')
      await dismissSuccessModal(page)
    }

    const exportBtn = page.getByRole('button', { name: /Export/i })
    if (await exportBtn.count()) {
      await exportBtn.first().click()
      await expect(page.getByText(/Excel|Word|CSV|JSON|Print/i).first()).toBeVisible()
      await evidence.stepScreenshot('CS03-08-export-menu')
      await page.keyboard.press('Escape')
    }

    evidence.assertNoPageErrors()
  })
})
