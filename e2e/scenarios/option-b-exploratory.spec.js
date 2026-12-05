/**
 * Option B exploratory passes — Save/Confirm sample, two people at once, bounded load (PMIS prompt §3 / §5).
 * Rewritten v1360 S10 G3: real routes and headings, and the double-click check counts rows in the database.
 * Deeper robustness (edit conflict, expired session, access removed mid-form, server error) is in
 * e2e/robustness/G4-robustness.spec.js.
 */
import { newWindow } from '../helpers/window.js'
import { test, expect } from '../fixtures/evidence.js'
import { LIMITS } from '../helpers/vitals.js'
import {
  signInPm,
  signInMember,
  mustSee,
  mustClick,
  mustLoadPage,
  expectSaved,
  saved,
  openDialog,
  expectSuccessAndDismiss,
} from './helpers.js'

const RUN = Date.now().toString().slice(-6)

test.describe('Option B exploratory', () => {
  test('Save/Confirm sample + two sessions + bounded load', async ({ page, evidence, browser }) => {
    test.setTimeout(20 * 60_000)

    await evidence.step('OB-01 PM sign in', async () => {
      await signInPm(page)
      await mustSee(page.locator('aside[aria-label="Sidebar navigation"]'), 'sidebar')
    }, { limitMs: LIMITS.navMs })

    await evidence.step('OB-02 empty project save refused', async () => {
      await page.goto('/pm/projects/create')
      await mustLoadPage(page, /Create New Project/i, 'Create New Project')
      await mustClick(page.getByRole('button', { name: /^Create Project$/ }), 'Create Project')
      await expect(openDialog(page).filter({ hasText: /created/i })).toHaveCount(0)
      await mustSee(page.getByText(/required|must|please/i).first(), 'a validation message')
    }, { a11y: 'advisory', soft: true })

    await evidence.step('OB-03 double-click save creates one business case', async () => {
      const title = `OB double click ${RUN}`
      await page.goto('/pm/initiation/business-case')
      await mustLoadPage(page, /^Business Cases$/, 'Business Cases')
      await mustClick(page.locator('main').getByRole('button', { name: /New Business Case/i }).first(), 'New Business Case')
      await mustLoadPage(page, /New Business Case/i, 'New Business Case')
      await page.getByPlaceholder(/clear, concise title for this business case/i) /* F44: label not linked */.fill(title)
      const create = page.getByRole('button', { name: /^Create Business Case$/ })
      await create.dblclick()
      await expectSuccessAndDismiss(page, { timeout: 30_000 })
      await expectSaved('business_cases', `case_title=eq.${encodeURIComponent(title)}&select=id`, 'the business case')
      await page.waitForTimeout(3_000)
      const rows = await saved('business_cases', `case_title=eq.${encodeURIComponent(title)}&select=id`)
      expect(rows, 'one business case after a double-click').toHaveLength(1)
    }, { a11y: 'advisory', soft: true, limitMs: LIMITS.saveMs })

    await evidence.step('OB-04 PM and team member signed in at the same time', async () => {
      const ctx = await newWindow(browser, {
        baseURL: process.env.E2E_PLATFORM_URL || 'http://localhost:5173',
        serviceWorkers: 'block',
      })
      try {
        const mp = await ctx.newPage()
        await signInMember(mp)
        await mp.goto('/platform/dashboard')
        await mustLoadPage(mp, /Dashboard/i, 'member dashboard')
        await page.goto('/platform/dashboard')
        await mustLoadPage(page, /Dashboard/i, 'PM dashboard')
      } finally {
        await ctx.close()
      }
    }, { soft: true, a11y: 'advisory' })

    await evidence.step('OB-05 bounded load — task list', async () => {
      await page.goto('/platform/schedule/activities')
      await mustLoadPage(page, /^Tasks$/, 'Tasks')
    }, { limitMs: LIMITS.listMs, soft: true, a11y: 'advisory' })

    await evidence.step('OB-06 bounded load — risk register', async () => {
      await page.goto('/pm/controls/risk-register')
      await mustLoadPage(page, /^Risk Register$/, 'Risk Register')
    }, { limitMs: LIMITS.listMs, soft: true, a11y: 'advisory' })

    // v1360 S10 G1: soft steps let the scenario run to the end; any failed or blocking step fails the test here.
    evidence.assertNoProblems()
  })
})
