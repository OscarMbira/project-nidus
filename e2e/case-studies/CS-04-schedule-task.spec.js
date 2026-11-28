import { test, expect } from '../fixtures/evidence.js'
import { skipWithoutCredentials, optionalEnv } from '../helpers/env.js'
import {
  clickPrimarySave,
  expectValidationOrNoSuccess,
  expectSuccessModal,
  dismissSuccessModal,
  openAuditTab,
} from '../helpers/forms.js'

const newTaskPath = optionalEnv('E2E_SCHEDULE_TASK_NEW_PATH', '/platform/schedule/tasks/new')

test.describe('CS-04 Schedule task routed form', () => {
  test('routed form, regional date, unsaved guard, save', async ({ page, evidence }) => {
    skipWithoutCredentials(test, 'E2E_PLATFORM', 'CS-04')

    await page.goto(newTaskPath)
    await expect(page).toHaveURL(/tasks\/new/i)
    // Must not be a modal-only overlay without routed URL (rule 65)
    await evidence.stepScreenshot('CS04-02-new-route')

    const nativeDate = page.locator('input[type="date"], input[type="datetime-local"]')
    expect(await nativeDate.count(), 'RegionalDateInput required — no native date inputs').toBe(0)
    await evidence.stepScreenshot('CS04-03-regional-date')

    const nameField = page.locator('#name, #title, input[name="name"], input[name="title"]').first()
    if (await nameField.count()) {
      await nameField.fill('Cutover rehearsal — East Hub')
    } else if (await page.getByLabel(/name|title|task/i).count()) {
      await page.getByLabel(/name|title|task/i).first().fill('Cutover rehearsal — East Hub')
    }

    await clickPrimarySave(page)
    // May validate missing dates — either validation or success is ok after filling more
    await evidence.stepScreenshot('CS04-04-validation')

    // Unsaved guard: dirty then navigate
    if (await nameField.count()) {
      await nameField.fill(`Cutover rehearsal — East Hub ${Date.now()}`)
    }
    page.once('dialog', async (d) => {
      await evidence.stepScreenshot('CS04-05-unsaved-guard')
      await d.dismiss()
    })
    await page.getByRole('button', { name: /^Back$/i }).first().click().catch(async () => {
      await page.goto('/platform/app/dashboard')
    })
    // If SPA guard uses custom modal instead of beforeunload:
    const discardModal = page.getByText(/unsaved|discard|leave/i)
    if (await discardModal.count()) {
      await evidence.stepScreenshot('CS04-05-unsaved-guard')
      const stay = page.getByRole('button', { name: /cancel|stay|keep/i })
      if (await stay.count()) await stay.first().click()
      await evidence.stepScreenshot('CS04-06-stay')
    }

    // Complete save if still on form
    if (page.url().includes('tasks/new') || page.url().includes('/edit')) {
      await clickPrimarySave(page)
      const maybeModal = page.getByRole('dialog')
      if (await maybeModal.isVisible().catch(() => false)) {
        await expectSuccessModal(page)
        await evidence.stepScreenshot('CS04-07-created')
        await dismissSuccessModal(page)
      }
    }

    if (await page.getByRole('tab', { name: /Audit/i }).count()) {
      await openAuditTab(page)
      await evidence.stepScreenshot('CS04-11-audit')
    }

    evidence.assertNoPageErrors()
  })
})
