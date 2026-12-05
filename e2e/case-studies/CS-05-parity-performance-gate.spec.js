import { newWindow } from '../helpers/window.js'
import { test, expect } from '../fixtures/evidence.js'
import { skipWithoutCredentials, optionalEnv, hasCredentials } from '../helpers/env.js'
import { expectValidationOrNoSuccess, openRiskCreateForm } from '../helpers/forms.js'
import { setTheme, assertReadableThemeSurfaces } from '../helpers/theme.js'
import { BUDGETS, assertWithinBudget } from '../fixtures/budgets.js'
import { writeEvidenceIndex } from '../helpers/evidenceIndex.js'
import { runId } from '../fixtures/evidence.js'
import { signInAs } from '../helpers/signin.js'

const riskList = optionalEnv('E2E_RISK_LIST_PATH', '/platform/risks/register')
const simRiskList = optionalEnv('E2E_SIM_RISK_LIST_PATH', '/simulator/practice-risk-register')

test.describe('CS-05 Platform ↔ Simulator parity & performance gate', () => {
  test('parity slice, budgets, theme, evidence index', async ({ page, evidence, browser }) => {
    skipWithoutCredentials(test, 'E2E_PLATFORM', 'CS-05')
    test.setTimeout(5 * 60_000)

    const timings = []
    const cases = []

    await signInAs(page, 'pm')
    await page.getByRole('button', { name: /Not now/i }).first().click({ timeout: 1500 }).catch(() => {})

    const tList = Date.now()
    await page.goto(riskList)
    await expect(page.locator('body')).toBeVisible()
    // Register may show Add Risk, or the hub may show Open Register first.
    await expect(
      page.getByRole('button', { name: /Add Risk|Open Register/i }).first(),
    ).toBeVisible({ timeout: 60_000 })
    const listElapsed = Date.now() - tList
    const listBudget = assertWithinBudget(listElapsed, BUDGETS.listReadyMs, 'platform risk list')
    timings.push({
      label: 'platform risk list',
      elapsedMs: listElapsed,
      budgetMs: BUDGETS.listReadyMs,
      ok: listBudget.ok,
    })
    await evidence.stepScreenshot('CS05-P-02-list')

    await openRiskCreateForm(page, riskList)
    await page.getByRole('button', { name: /^Next$/i }).click()
    await expectValidationOrNoSuccess(page)
    await evidence.stepScreenshot('CS05-P-03-val')

    await setTheme(page, 'light')
    await assertReadableThemeSurfaces(page)
    await evidence.stepScreenshot('CS05-P-theme-light')
    await setTheme(page, 'dark')
    await evidence.stepScreenshot('CS05-P-theme-dark')
    evidence.assertNoPageErrors()
    cases.push({ id: 'CS-05-platform-slice', status: 'PASS' })

    if (!hasCredentials('E2E_SIM')) {
      cases.push({ id: 'CS-05-simulator-slice', status: 'SKIP-SIM', notes: 'E2E_SIM_* not set' })
    } else {
      const ctx = await newWindow(browser, {
        baseURL: process.env.E2E_SIMULATOR_URL || 'http://localhost:5174',
        serviceWorkers: 'block',
      })
      const sim = await ctx.newPage()
      await signInAs(sim, 'learner', {
        path: '/simulator/login',
        button: /Sign in to Simulator/i,
        requireSidebar: false,
      })
      const tSim = Date.now()
      await sim.goto(simRiskList)
      await expect(sim.locator('body')).toBeVisible()
      const simElapsed = Date.now() - tSim
      const simBudget = assertWithinBudget(simElapsed, BUDGETS.listReadyMs, 'simulator risk list')
      timings.push({
        label: 'simulator risk list',
        elapsedMs: simElapsed,
        budgetMs: BUDGETS.listReadyMs,
        ok: simBudget.ok,
      })
      await sim.screenshot({ path: `${evidence.evidenceRoot}/CS05-S-02-list-pass.png`, fullPage: true }).catch(() => {})

      const createBtn = sim
        .getByRole('button', { name: /Create Risk|Add Risk|New Risk|^Create$|^New$/i })
        .or(sim.getByRole('link', { name: /Create Risk|Add Risk|New Risk/i }))
        .first()
      if (await createBtn.count()) {
        await createBtn.click()
        const nextOrSave = sim.getByRole('button', { name: /^(Next|Save|Create Risk|Create|Submit)\b/i }).first()
        if (await nextOrSave.count()) {
          await nextOrSave.click()
          await expectValidationOrNoSuccess(sim)
        }
      }
      cases.push({ id: 'CS-05-simulator-slice', status: 'PASS' })
      await ctx.close()
    }

    writeEvidenceIndex({
      evidenceRoot: evidence.evidenceRoot,
      runId: evidence.runId || runId,
      cases: [
        { id: 'CS-01', status: 'see suite' },
        { id: 'CS-02', status: 'see suite' },
        { id: 'CS-03', status: 'see suite' },
        { id: 'CS-04', status: 'see suite' },
        ...cases,
      ],
      steps: evidence.steps,
      timings,
      meta: {
        startedAt: new Date().toISOString(),
        platformUrl: process.env.E2E_PLATFORM_URL,
        simulatorUrl: process.env.E2E_SIMULATOR_URL,
        plannerUrl: process.env.E2E_PLANNER_URL,
      },
    })

    evidence.assertNoPageErrors()
  })
})
