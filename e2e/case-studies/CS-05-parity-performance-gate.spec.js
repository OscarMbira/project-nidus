import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { test, expect } from '../fixtures/evidence.js'
import { skipWithoutCredentials, optionalEnv, hasCredentials } from '../helpers/env.js'
import { expectValidationOrNoSuccess, clickPrimarySave } from '../helpers/forms.js'
import { setTheme, assertReadableThemeSurfaces } from '../helpers/theme.js'
import { BUDGETS, assertWithinBudget } from '../fixtures/budgets.js'
import { writeEvidenceIndex } from '../helpers/evidenceIndex.js'
import { evidenceRoot, runId } from '../fixtures/evidence.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const riskList = optionalEnv('E2E_RISK_LIST_PATH', '/platform/risks/register')
const riskCreate = optionalEnv('E2E_RISK_CREATE_PATH', '/platform/risks/new')
const simRiskList = optionalEnv('E2E_SIM_RISK_LIST_PATH', '/simulator/practice-risk-register')
const simRiskCreate = optionalEnv('E2E_SIM_RISK_CREATE_PATH', '/simulator/practice-risk-register/new')

test.describe('CS-05 Platform ↔ Simulator parity & performance gate', () => {
  test('parity slice, budgets, theme, evidence index', async ({ page, evidence, browser }) => {
    skipWithoutCredentials(test, 'E2E_PLATFORM', 'CS-05')

    const timings = []
    const cases = []

    // Platform slice
    const tList = Date.now()
    await page.goto(riskList)
    await expect(page.locator('body')).toBeVisible()
    const listElapsed = Date.now() - tList
    timings.push({ label: 'platform risk list', elapsedMs: listElapsed, budgetMs: BUDGETS.listReadyMs, ok: listElapsed <= BUDGETS.listReadyMs })
    assertWithinBudget(listElapsed, BUDGETS.listReadyMs, 'platform risk list')
    await evidence.stepScreenshot('CS05-P-02-list')

    await page.goto(riskCreate)
    await clickPrimarySave(page)
    await expectValidationOrNoSuccess(page)
    await evidence.stepScreenshot('CS05-P-03-val')

    await setTheme(page, 'light')
    await assertReadableThemeSurfaces(page)
    await evidence.stepScreenshot('CS05-P-theme-light')
    await setTheme(page, 'dark')
    await evidence.stepScreenshot('CS05-P-theme-dark')
    evidence.assertNoPageErrors()
    cases.push({ id: 'CS-05-platform-slice', status: 'PASS' })

    // Simulator slice
    if (!hasCredentials('E2E_SIM')) {
      cases.push({ id: 'CS-05-simulator-slice', status: 'SKIP-SIM', notes: 'E2E_SIM_* not set' })
    } else {
      const ctx = await browser.newContext({
        storageState: path.join(__dirname, '..', '.auth', 'simulator.json'),
        baseURL: process.env.E2E_SIMULATOR_URL || 'http://localhost:5174',
      })
      const sim = await ctx.newPage()
      const tSim = Date.now()
      await sim.goto(simRiskList)
      await expect(sim.locator('body')).toBeVisible()
      const simElapsed = Date.now() - tSim
      timings.push({ label: 'simulator risk list', elapsedMs: simElapsed, budgetMs: BUDGETS.listReadyMs, ok: simElapsed <= BUDGETS.listReadyMs })
      assertWithinBudget(simElapsed, BUDGETS.listReadyMs, 'simulator risk list')
      await sim.screenshot({ path: path.join(evidence.evidenceRoot, 'CS05-S-02-list-pass.png'), fullPage: true })
      evidence.steps.push({ name: 'CS05-S-02-list', status: 'pass', file: path.relative(process.cwd(), path.join(evidence.evidenceRoot, 'CS05-S-02-list-pass.png')) })

      await sim.goto(simRiskCreate)
      const save = sim.getByRole('button', { name: /^(Save|Create|Submit)$/i }).or(sim.locator('button[type="submit"]')).first()
      if (await save.count()) {
        await save.click()
        await expectValidationOrNoSuccess(sim)
        await sim.screenshot({ path: path.join(evidence.evidenceRoot, 'CS05-S-03-val-pass.png'), fullPage: true })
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

    evidence.writeCollectors('CS05')
    evidence.assertNoPageErrors()
  })
})
