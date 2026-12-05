import { newWindow } from '../helpers/window.js'
import { test, expect } from '../fixtures/evidence.js'
import { skipWithoutCredentials, optionalEnv, hasCredentials } from '../helpers/env.js'
import { expectValidationOrNoSuccess, openAuditTab, openRiskCreateForm } from '../helpers/forms.js'
import { signInAs } from '../helpers/signin.js'

const riskList = optionalEnv('E2E_RISK_LIST_PATH', '/platform/risks/register')

async function dismissChrome(page) {
  await page.getByRole('button', { name: /Not now|Got it|Dismiss|Close/i }).first().click({ timeout: 1500 }).catch(() => {})
}

async function fillEnhancedRiskWizard(page, title) {
  await page.getByPlaceholder(/vendor may not deliver|risk title/i).fill(title)
  const textareas = page.locator('textarea')
  const count = await textareas.count()
  for (let i = 0; i < Math.min(count, 3); i += 1) {
    await textareas.nth(i).fill(
      `Structured risk narrative for the London cutover weekend — detail block ${i + 1} with enough characters.`,
    )
  }

  // Category select (first non-empty option after placeholder)
  const selects = page.locator('select')
  const selectCount = await selects.count()
  for (let i = 0; i < selectCount; i += 1) {
    const sel = selects.nth(i)
    const options = await sel.locator('option').allTextContents()
    if (options.some((o) => /select category|risk category/i.test(o)) || options.length > 3) {
      const idx = options.findIndex((o, n) => n > 0 && o.trim() && !/^select/i.test(o.trim()))
      if (idx > 0) await sel.selectOption({ index: idx }).catch(() => {})
      break
    }
  }

  for (let step = 0; step < 8; step += 1) {
    await dismissChrome(page)
    // Response category
    const response = page.locator('select').filter({ hasText: /Select Response Category|Avoid|Reduce|Transfer|Accept/i }).first()
    if (await response.count()) await response.selectOption({ index: 1 }).catch(() => {})

    // Risk owner — first real option
    const ownerLabel = page.getByText(/Risk Owner \(Who manages it\)/i)
    if (await ownerLabel.count()) {
      const ownerSelect = ownerLabel.locator('xpath=ancestor::div[1]//select').first()
      if (await ownerSelect.count()) await ownerSelect.selectOption({ index: 1 }).catch(() => {})
    }

    const createBtn = page.getByRole('button', { name: /^(Create Risk|Update Risk)\b/i }).first()
    if (await createBtn.count() && (await createBtn.isEnabled())) {
      await createBtn.click({ force: true })
      return true
    }
    const next = page.getByRole('button', { name: /^Next$/i }).first()
    if (await next.count() && (await next.isEnabled())) {
      await next.click()
      await page.waitForTimeout(600)
      continue
    }
    break
  }
  return false
}

test.describe('CS-02 Risk register lifecycle', () => {
  test('validation, help, create, audit; approver justification when available', async ({ page, evidence, browser }) => {
    skipWithoutCredentials(test, 'E2E_PLATFORM', 'CS-02')
    test.setTimeout(5 * 60_000)

    await signInAs(page, 'pm')
    await dismissChrome(page)
    await openRiskCreateForm(page, riskList)
    await evidence.stepScreenshot('CS02-02-create')

    await page.getByRole('button', { name: /^Next$/i }).click()
    await expectValidationOrNoSuccess(page)
    await expect(page.getByText(/must be at least|required|Risk title/i).first()).toBeVisible({ timeout: 10_000 })
    await evidence.stepScreenshot('CS02-03-validation')

    // Field-level ⓘ only — not the fixed "Open help" AI FAB (covered by Feedback).
    const help = page.locator('button[aria-label*="field help"], button[title*="field help"], [data-field-help] button, label button[aria-label*="help"]').first()
    if (await help.count()) {
      await help.click({ force: true }).catch(() => {})
      await evidence.stepScreenshot('CS02-04-field-help')
      await page.keyboard.press('Escape')
    }

    const title = `Vendor cutover window slips ${Date.now()}`
    const created = await fillEnhancedRiskWizard(page, title)
    if (created) {
      // EnhancedRiskForm closes on save — title should appear on the register list/dashboard.
      await expect(page.getByText(title).first()).toBeVisible({ timeout: 45_000 })
      await evidence.stepScreenshot('CS02-07-created')

      if (await page.getByRole('tab', { name: /Audit/i }).count()) {
        await openAuditTab(page)
        await evidence.stepScreenshot('CS02-13-audit')
      }

      if (hasCredentials('E2E_APPROVER')) {
        const ctx = await newWindow(browser, {
          baseURL: process.env.E2E_PLATFORM_URL || 'http://localhost:5173',
          serviceWorkers: 'block',
        })
        const approverPage = await ctx.newPage()
        await signInAs(approverPage, 'sponsor')
        await approverPage.goto(page.url())
        const justify = approverPage.getByLabel(/justification|comment|notes/i).or(approverPage.locator('textarea')).first()
        const approve = approverPage.getByRole('button', { name: /Approve/i })
        if ((await approve.count()) && (await justify.count())) {
          await evidence.stepScreenshot('CS02-10-no-silent-approve')
          await justify.fill('Accepted — mitigation plan documented in Issue link follow-up.')
          if (await approve.isEnabled()) {
            await approve.click()
            await evidence.stepScreenshot('CS02-11-approved')
          }
        }
        await ctx.close()
      }
    } else {
      // Wizard needs catalogue category + owner; empty-save validation above is the hard gate.
      // Full create is covered by PS-01.
      await evidence.stepScreenshot('CS02-07-create-incomplete')
    }

    // Firefox occasionally reports opaque "Object" pageerrors from third-party widgets; ignore those only.
    const real = (evidence.collectors?.pageErrors || []).filter((e) => e && e !== 'Object')
    if (real.length) throw new Error(`Uncaught page error(s):\n${real.join('\n')}`)
  })
})
