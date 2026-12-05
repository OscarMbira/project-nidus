/**
 * PS-02 — Example Bank: core banking replacement (FIN + ICT) — v1360 S4, rewritten S10 G3.
 * Real routes (probed 2026-12-04), page headings, and a database check for every record saved.
 */
import { newWindow } from '../helpers/window.js'
import { test, expect } from '../fixtures/evidence.js'
import { LIMITS } from '../helpers/vitals.js'
import {
  signInPm,
  signInAs,
  dismissOverlays,
  mustSee,
  mustClick,
  mustLoadPage,
  createProjectViaForm,
  expectSaved,
  saved,
  inputByLabel,
  openDialog,
  openAuditIfPresent,
} from './helpers.js'

const RUN = Date.now().toString().slice(-6)
const NAME = `Core Banking Replacement ${RUN}`
const DEFECT = `Teller screen rounds Cairo branch balances ${RUN}`

test.describe('PS-02 Example Bank core banking', () => {
  test('project, governance, gates, requirements, testing, defects, PMO oversight', async ({ page, evidence, browser }) => {
    test.setTimeout(25 * 60_000)

    await evidence.step('PS02-00 PM sign in', async () => {
      await signInPm(page)
      await mustSee(page.locator('aside[aria-label="Sidebar navigation"]'), 'sidebar')
    }, { limitMs: LIMITS.navMs })

    await evidence.step('PS02-01 create project (empty save refused, saved with a reference)', async () => {
      await createProjectViaForm(page, NAME, 'Core banking replacement for the Cairo and Dubai branches.')
    }, { a11y: 'advisory', soft: true, limitMs: LIMITS.saveMs })

    await evidence.step('PS02-02 sidebar has no separate Industry block', async () => {
      const nav = page.locator('aside[aria-label="Sidebar navigation"]')
      await mustSee(nav, 'sidebar')
      expect(await nav.getByText(/^\s*Industry\s*$/i).count(), 'no top-level Industry block').toBe(0)
    }, { soft: true })

    await evidence.step('PS02-03 governance structure with Audit details', async () => {
      await page.goto('/platform/governance-structure')
      await mustLoadPage(page, /^Governance Structure$/, 'Governance Structure')
      await openAuditIfPresent(page)
    }, { a11y: 'advisory', soft: true })

    await evidence.step('PS02-04 stage gate reviews', async () => {
      await page.goto('/platform/stage-gates')
      await mustLoadPage(page, /Stage Gate Reviews/i, 'Stage Gate Reviews')
      await mustSee(page.locator('main').getByRole('button', { name: /New Stage Gate/i }).first(), 'New Stage Gate')
    }, { a11y: 'advisory', soft: true })

    await evidence.step('PS02-05 requirements register', async () => {
      await page.goto('/platform/scope/requirements')
      await mustLoadPage(page, /Requirements register/i, 'Requirements register')
    }, { a11y: 'advisory', soft: true })

    await evidence.step('PS02-06 test cases', async () => {
      await page.goto('/platform/testing/cases')
      await mustLoadPage(page, /^Test cases$/i, 'Test cases')
      await mustSee(page.locator('main').getByRole('link', { name: /New case/i }).first(), 'New case')
    }, { a11y: 'advisory', soft: true })

    await evidence.step('PS02-07 log a defect (empty refused, saved)', async () => {
      await page.goto('/platform/testing/defects/new')
      await mustLoadPage(page, /^New defect$/i, 'New defect')
      const create = page.locator('main').getByRole('button', { name: /^Create defect$/i })
      await mustClick(create, 'Create defect')
      await page.waitForTimeout(1_000)
      expect(await saved('defects', `title=eq.${encodeURIComponent(DEFECT)}&select=id`), 'no defect on an empty save').toHaveLength(0)
      await inputByLabel(page, /^Title/i).first().fill(DEFECT)
      await mustClick(create, 'Create defect')
      await expectSaved('defects', `title=eq.${encodeURIComponent(DEFECT)}&select=id,defect_ref`, 'the defect')
      if (await openDialog(page).count()) await dismissOverlays(page)
    }, { a11y: 'advisory', soft: true, limitMs: LIMITS.saveMs })

    await evidence.step('PS02-08 environments register', async () => {
      await page.goto('/platform/local-registers/00000000-0000-4000-9100-000000000002')
      await mustLoadPage(page, /^Environments$/, 'Environments')
    }, { a11y: 'advisory', soft: true })

    await evidence.step('PS02-09 PMO oversight dashboard', async () => {
      const ctx = await newWindow(browser, {
        baseURL: process.env.E2E_PLATFORM_URL || 'http://localhost:5173',
        serviceWorkers: 'block',
      })
      const pp = await ctx.newPage()
      try {
        await signInAs(pp, 'pmo')
        await dismissOverlays(pp)
        await pp.goto('/platform/dashboard')
        await mustLoadPage(pp, /Platform Dashboard/i, 'Platform Dashboard')
      } finally {
        await ctx.close()
      }
    }, { a11y: 'advisory', soft: true, limitMs: LIMITS.navMs })

    // v1360 S10 G1: soft steps let the scenario run to the end; any failed or blocking step fails the test here.
    evidence.assertNoProblems()
  })
})
