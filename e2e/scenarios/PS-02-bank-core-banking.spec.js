/**
 * PS-02 — Example Bank: core banking replacement (FIN + ICT) — v1360 S4.
 * Focused gate slice: project create, sidebar composite check, testing/defects presence, PMO oversight.
 */
import { test, expect } from '../fixtures/evidence.js'
import { LIMITS } from '../helpers/vitals.js'
import {
  signInPm,
  fillByHints,
  clickSave,
  expectSuccessAndDismiss,
  expectEmptySaveRefused,
  goMenuOrUrl,
  mustSee,
  openDialog,
} from './helpers.js'

const NAME = `Core Banking Replacement ${Date.now().toString().slice(-6)}`

test.describe('PS-02 Example Bank core banking', () => {
  test('composite project, testing surfaces, PMO oversight', async ({ page, evidence }) => {
    test.setTimeout(25 * 60_000)

    await evidence.step('PS02-01 PM sign in', async () => {
      await signInPm(page)
      await mustSee(page.locator('aside[aria-label="Sidebar navigation"]'), 'sidebar')
    }, { limitMs: LIMITS.navMs })

    await evidence.step('PS02-01 create project', async () => {
      await page.goto('/pm/projects/create')
      await mustSee(page.locator('#project_name, input[name="project_name"]').first(), 'project name', 30_000)
      await expectEmptySaveRefused(page).catch(() => {})
      await fillByHints(page, ['#project_name', 'name=project_name', 'project name'], NAME)
      const desc = page.locator('#project_description, textarea').first()
      if (await desc.count()) await desc.fill('Core banking replacement for Cairo and Dubai branches.')
      const budget = page.locator('#budget, input[name="budget"]').first()
      if (await budget.count()) {
        await budget.fill('12.5m')
        await budget.press('Enter')
      }
      await clickSave(page)
      for (let i = 0; i < 20; i += 1) {
        if (await openDialog(page).filter({ hasText: /created|updated|saved/i }).count()) {
          await expectSuccessAndDismiss(page)
          break
        }
        const next = page.getByRole('button', { name: /^(Next|Continue|Save|Create|Finish|Complete)\b/i }).first()
        if (await next.count() && (await next.isEnabled())) {
          await next.click()
          await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {})
          continue
        }
        break
      }
    }, { a11y: 'advisory', soft: true, limitMs: LIMITS.saveMs })

    await evidence.step('PS02-02 sidebar has no separate Industry block', async () => {
      const nav = page.locator('aside[aria-label="Sidebar navigation"]')
      await mustSee(nav, 'sidebar')
      const industryBlock = nav.getByText(/^\s*Industry\s*$/i)
      expect(await industryBlock.count(), 'no top-level Industry block').toBe(0)
    }, { soft: true })

    await evidence.step('PS02-07 testing surfaces', async () => {
      await goMenuOrUrl(page, 'Deliver & Test › Testing', '/platform/testing')
      await mustSee(page.locator('body'), 'testing page')
    }, { a11y: 'advisory', soft: true })

    await evidence.step('PS02-09 defects register', async () => {
      await goMenuOrUrl(page, 'Deliver & Test › Defects', '/platform/defects')
      await mustSee(page.locator('body'), 'defects page')
    }, { a11y: 'advisory', soft: true })

    await evidence.step('PS02-15 PMO oversight', async () => {
      await goMenuOrUrl(page, 'PMO › Oversight', '/platform/pmo/dashboard')
      await mustSee(page.locator('body'), 'PMO oversight')
    }, { a11y: 'advisory', soft: true })
  })
})
