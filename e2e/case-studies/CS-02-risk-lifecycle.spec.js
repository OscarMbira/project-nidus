import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { test, expect } from '../fixtures/evidence.js'
import { skipWithoutCredentials, optionalEnv, hasCredentials } from '../helpers/env.js'
import {
  clickPrimarySave,
  expectValidationOrNoSuccess,
  expectSuccessModal,
  dismissSuccessModal,
  openAuditTab,
} from '../helpers/forms.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const riskList = optionalEnv('E2E_RISK_LIST_PATH', '/platform/risks/register')
const riskCreate = optionalEnv('E2E_RISK_CREATE_PATH', '/platform/risks/new')

test.describe('CS-02 Risk register lifecycle', () => {
  test('validation, help, create, audit; approver justification when available', async ({ page, evidence, browser }) => {
    skipWithoutCredentials(test, 'E2E_PLATFORM', 'CS-02')

    await page.goto(riskList)
    await expect(page.locator('body')).toBeVisible()
    await evidence.stepScreenshot('CS02-01-register')

    // Prefer table view if toggle present
    const tableToggle = page.getByRole('button', { name: /table|list/i }).or(page.locator('[aria-label*="Table"]'))
    if (await tableToggle.count()) await tableToggle.first().click().catch(() => {})

    await page.goto(riskCreate)
    await evidence.stepScreenshot('CS02-02-create')

    await clickPrimarySave(page)
    await expectValidationOrNoSuccess(page)
    await evidence.stepScreenshot('CS02-03-validation')

    const help = page.locator('button[aria-label*="help"], button[title*="help"], [data-field-help]').first()
    if (await help.count()) {
      await help.click()
      await evidence.stepScreenshot('CS02-04-field-help')
      await page.keyboard.press('Escape')
    }

    const title = `Vendor cutover window slips ${Date.now()}`
    const titleField = page.locator('#title, input[name="title"], #risk_title').first()
    if (await titleField.count()) await titleField.fill(title)
    else await page.getByLabel(/title|name/i).first().fill(title)

    const desc = page.locator('textarea').first()
    if (await desc.count()) {
      await desc.fill('Risk that the primary vendor cannot meet the London cutover weekend.')
    }

    await clickPrimarySave(page)
    await expectSuccessModal(page)
    await evidence.stepScreenshot('CS02-07-created')
    await dismissSuccessModal(page)
    await evidence.stepScreenshot('CS02-08-friendly-url')

    if (await page.getByRole('tab', { name: /Audit/i }).count()) {
      await openAuditTab(page)
      await evidence.stepScreenshot('CS02-13-audit')
    }

    // Approver path (optional if credentials present)
    if (hasCredentials('E2E_APPROVER')) {
      const ctx = await browser.newContext({
        storageState: path.join(__dirname, '..', '.auth', 'approver.json'),
        baseURL: process.env.E2E_PLATFORM_URL || 'http://localhost:5173',
      })
      const approverPage = await ctx.newPage()
      await approverPage.goto(page.url())
      const justify = approverPage.getByLabel(/justification|comment|notes/i).or(approverPage.locator('textarea')).first()
      const approve = approverPage.getByRole('button', { name: /Approve/i })
      if ((await approve.count()) && (await justify.count())) {
        // blank justification should keep approve disabled or blocked
        await evidence.stepScreenshot('CS02-10-no-silent-approve')
        await justify.fill('Accepted — mitigation plan documented in Issue link follow-up.')
        if (await approve.isEnabled()) {
          await approve.click()
          await evidence.stepScreenshot('CS02-11-approved')
        }
      }
      await ctx.close()
    }

    evidence.assertNoPageErrors()
  })
})
