/**
 * PS-04 — Example Group annual portfolio selection — v1360 S6, rewritten S10 G3.
 * PMO admin and portfolio manager each create a portfolio (database check); scoring, scenarios, levelling.
 */
import { newWindow } from '../helpers/window.js'
import { test, expect } from '../fixtures/evidence.js'
import { LIMITS } from '../helpers/vitals.js'
import {
  signInAs,
  dismissOverlays,
  mustSee,
  mustClick,
  mustLoadPage,
  expectSaved,
  saved,
  fillRequiredFields,
  fillFlaggedFields,
  withWindowShot,
} from './helpers.js'

const RUN = Date.now().toString().slice(-6)
const PORTFOLIO = `Example Group Change Portfolio ${RUN}`
const PM_PORTFOLIO = `Example Group Digital Portfolio ${RUN}`

/** Create Portfolio: an empty save is refused, a filled one is saved with a code (database check). */
async function createPortfolio(pp, name) {
  await pp.goto('/platform/portfolio/create')
  await mustLoadPage(pp, /Create Portfolio/i, 'Create Portfolio')
  const create = pp.locator('main').getByRole('button', { name: /^Create Portfolio$/ })
  const rows = () => saved('portfolios', `portfolio_name=eq.${encodeURIComponent(name)}&select=id`)
  await mustClick(create, 'Create Portfolio')
  await pp.waitForTimeout(1_000)
  expect(await rows(), 'an empty portfolio is refused').toHaveLength(0)
  await pp.locator('input[name="portfolio_name"]').fill(name)
  await fillRequiredFields(pp.locator('main'))
  await mustClick(create, 'Create Portfolio')
  // While a save runs the button reads "Saving..."; wait for it to finish (the form gives up after 20 s).
  const saving = pp.locator('main').getByRole('button', { name: /^Saving/ })
  for (let round = 0; round < 3; round += 1) {
    await pp.waitForTimeout(1_000)
    await saving.waitFor({ state: 'hidden', timeout: 30_000 }).catch(() => {})
    if ((await rows()).length) break
    if (!new URL(pp.url()).pathname.includes('/portfolio/create')) break // saved: the form returned to the list
    if (!(await fillFlaggedFields(pp))) {
      const shown = await pp.locator('main [role="alert"], main .text-red-600, main .text-red-700').allInnerTexts().catch(() => [])
      if (shown.length) throw new Error(`Portfolio not saved: ${shown.join(' | ').slice(0, 200)}`)
      break
    }
    await mustClick(create, 'Create Portfolio')
  }
  const [row] = await expectSaved('portfolios', `portfolio_name=eq.${encodeURIComponent(name)}&select=id,portfolio_code`, 'the portfolio')
  if (!row.portfolio_code) throw new Error('Portfolio saved without a code')
  // The form returns to the list: the new portfolio is listed there (and the list has finished loading, so the
  // next page load does not cut its request off mid-flight).
  await mustSee(pp.locator('main').getByText(name).first(), `"${name}" on the portfolio list`, 30_000)
  return row
}

test.describe('PS-04 Example Group portfolio selection', () => {
  test('portfolio create, scoring, scenarios and levelling', async ({ page, evidence, browser }) => {
    test.setTimeout(20 * 60_000)

    await evidence.step('PS04-00 portfolio manager sign in', async () => {
      await signInAs(page, 'portfolio')
      await dismissOverlays(page)
      await mustSee(page.locator('aside[aria-label="Sidebar navigation"]'), 'sidebar')
    }, { limitMs: LIMITS.navMs })

    await evidence.step('PS04-01 portfolio list', async () => {
      await page.goto('/platform/portfolio')
      await mustLoadPage(page, /^Portfolio/i, 'Portfolio')
    }, { a11y: 'advisory', soft: true })

    await evidence.step('PS04-02 PMO admin creates a portfolio (empty refused, saved with a code)', async () => {
      const ctx = await newWindow(browser, { baseURL: process.env.E2E_PLATFORM_URL || 'http://localhost:5173' })
      try {
        const pp = await ctx.newPage()
        await withWindowShot(pp, 'PMO portfolio create', async () => {
          await signInAs(pp, 'pmo')
          await dismissOverlays(pp)
          await createPortfolio(pp, PORTFOLIO)
        })
      } finally {
        await ctx.close()
      }
    }, { a11y: 'advisory', soft: true, limitMs: LIMITS.saveMs })

    // v1360 F40 (owner decision 2026-12-04): portfolio managers create portfolios in their own organisation and
    // can edit the ones they created (SQL v1676).
    await evidence.step('PS04-02b portfolio manager creates a portfolio and can edit it (F40)', async () => {
      const row = await createPortfolio(page, PM_PORTFOLIO)
      await page.goto(`/platform/portfolio/edit/${row.id}`)
      await mustLoadPage(page, /(Edit|View) Portfolio/i, 'Edit Portfolio')
      await mustSee(page.locator('main').getByRole('button', { name: /^Update Portfolio$/ }), 'Update Portfolio')
    }, { a11y: 'advisory', soft: true, limitMs: LIMITS.saveMs })

    await evidence.step('PS04-03 portfolio scoring', async () => {
      await page.goto('/platform/portfolio/scoring')
      await mustLoadPage(page, /Portfolio scoring/i, 'Portfolio scoring')
    }, { a11y: 'advisory', soft: true })

    await evidence.step('PS04-04 portfolio scenarios', async () => {
      await page.goto('/platform/portfolio/scenarios')
      await mustLoadPage(page, /Portfolio scenarios/i, 'Portfolio scenarios')
    }, { a11y: 'advisory', soft: true })

    await evidence.step('PS04-05 level resources', async () => {
      await page.goto('/platform/resources/levelling')
      await mustLoadPage(page, /Level resources/i, 'Level resources')
    }, { a11y: 'advisory', soft: true })

    // v1360 S10 G1: soft steps let the scenario run to the end; any failed or blocking step fails the test here.
    evidence.assertNoProblems()
  })
})
