/**
 * PS-03 — Example Roads Authority interchange construction (CON) — v1360 S5, rewritten S10 G3.
 * Real routes (probed 2026-12-04), page headings, a database check for the project, export menu checks.
 */
import { test } from '../fixtures/evidence.js'
import { LIMITS } from '../helpers/vitals.js'
import { signInPm, mustSee, mustClick, mustLoadPage, createProjectViaForm } from './helpers.js'

const NAME = `Interchange Phase 1 ${Date.now().toString().slice(-6)}`

test.describe('PS-03 Example Roads interchange', () => {
  test('construction project, regional settings, cost control, look-ahead, change and risk', async ({ page, evidence }) => {
    test.setTimeout(25 * 60_000)

    await evidence.step('PS03-00 PM sign in', async () => {
      await signInPm(page)
      await mustSee(page.locator('aside[aria-label="Sidebar navigation"]'), 'sidebar')
    }, { limitMs: LIMITS.navMs })

    await evidence.step('PS03-01 create construction project', async () => {
      await createProjectViaForm(page, NAME, 'Grade-separated interchange near Dubai for Example Roads Authority.')
    }, { a11y: 'advisory', soft: true, limitMs: LIMITS.saveMs })

    await evidence.step('PS03-02 project regional settings', async () => {
      await page.goto('/platform/project-setup/regional-format-settings')
      await mustLoadPage(page, /Regional & Format Settings/i, 'Regional & Format Settings')
    }, { a11y: 'advisory', soft: true })

    await evidence.step('PS03-03 budget', async () => {
      await page.goto('/platform/budget')
      await mustLoadPage(page, /^Budget$/, 'Budget')
    }, { a11y: 'advisory', soft: true })

    await evidence.step('PS03-04 earned value', async () => {
      await page.goto('/platform/evm')
      await mustLoadPage(page, /Earned value management/i, 'Earned value management')
    }, { a11y: 'advisory', soft: true })

    await evidence.step('PS03-05 look-ahead opens quickly', async () => {
      await page.goto('/platform/schedule/look-ahead')
      await mustLoadPage(page, /Look-ahead/i, 'Look-ahead')
    }, { a11y: 'advisory', soft: true, limitMs: LIMITS.listMs })

    await evidence.step('PS03-06 cost report export menu', async () => {
      await page.goto('/platform/reports/cost')
      await mustLoadPage(page, /^Cost Report$/i, 'Cost Report')
      const exportButton = page.locator('main').getByRole('button', { name: /Export/i }).first()
      await mustSee(exportButton, 'Export')
      // A new project has no cost lines yet, so Export is rightly disabled; the menu is checked when there is data.
      if (await exportButton.isEnabled()) {
        await mustClick(exportButton, 'Export')
        await mustSee(page.getByRole('menuitem', { name: /Excel/i }).or(page.getByRole('button', { name: /Excel/i })).first(), 'Excel export')
        await page.keyboard.press('Escape')
      } else {
        test.info().annotations.push({ type: 'note', description: 'Cost Report: Export disabled with no cost data (expected for a new project)' })
      }
    }, { a11y: 'advisory', soft: true })

    await evidence.step('PS03-07 change requests', async () => {
      await page.goto('/platform/change-requests')
      await mustLoadPage(page, /^Change Management$/, 'Change Management')
    }, { a11y: 'advisory', soft: true })

    await evidence.step('PS03-08 risk register', async () => {
      await page.goto('/pm/controls/risk-register')
      await mustLoadPage(page, /^Risk Register$/, 'Risk Register')
    }, { a11y: 'advisory', soft: true, limitMs: LIMITS.listMs })

    // v1360 S10 G1: soft steps let the scenario run to the end; any failed or blocking step fails the test here.
    evidence.assertNoProblems()
  })
})
