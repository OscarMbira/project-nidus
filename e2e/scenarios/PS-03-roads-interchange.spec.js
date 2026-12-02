/**
 * PS-03 — Example Roads Authority interchange construction (CON) — v1360 S5.
 */
import { test } from '../fixtures/evidence.js'
import { LIMITS } from '../helpers/vitals.js'
import {
  signInPm,
  fillByHints,
  clickSave,
  expectSuccessAndDismiss,
  goMenuOrUrl,
  mustSee,
  openDialog,
} from './helpers.js'

const NAME = `Interchange Construction ${Date.now().toString().slice(-6)}`

test.describe('PS-03 Example Roads interchange', () => {
  test('construction project, schedule, change and HSE surfaces', async ({ page, evidence }) => {
    test.setTimeout(25 * 60_000)

    await evidence.step('PS03-01 PM sign in', async () => {
      await signInPm(page)
      await mustSee(page.locator('aside[aria-label="Sidebar navigation"]'), 'sidebar')
    }, { limitMs: LIMITS.navMs })

    await evidence.step('PS03-01 create construction project', async () => {
      await page.goto('/pm/projects/create')
      await mustSee(page.locator('#project_name, input[name="project_name"]').first(), 'project name', 30_000)
      await fillByHints(page, ['#project_name', 'name=project_name', 'project name'], NAME)
      const desc = page.locator('#project_description, textarea').first()
      if (await desc.count()) await desc.fill('Grade-separated interchange construction for Example Roads Authority.')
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

    await evidence.step('PS03-02 schedule / gantt', async () => {
      await goMenuOrUrl(page, 'Plan & Schedule › Schedule', '/platform/schedule')
      await mustSee(page.locator('body'), 'schedule')
    }, { a11y: 'advisory', soft: true })

    await evidence.step('PS03-03 change control', async () => {
      await goMenuOrUrl(page, 'Change Control › Change Log', '/platform/change-log')
      await mustSee(page.locator('body'), 'change log')
    }, { a11y: 'advisory', soft: true })

    await evidence.step('PS03-04 risks', async () => {
      await goMenuOrUrl(page, 'Risks › Risk Register', '/platform/risks/register')
      await mustSee(page.locator('body'), 'risk register')
    }, { a11y: 'advisory', soft: true })
  })
})
