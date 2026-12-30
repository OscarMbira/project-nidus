/**
 * EW-01 — Early Warning end to end (v1365 Slice 10, D5). Run on its own in Chromium, Firefox and Edge:
 *   npx playwright test -c e2e/playwright.config.js --project=scenarios-chromium e2e/scenarios/EW-01
 *
 *   1. the test organisation gets early access to the module (service key, as Admin would);
 *   2. an overdue, unfinished milestone is added to the baseline project;
 *   3. the PM presses "Check now" and the project shows At risk;
 *   4. the PM acknowledges the warning with a note (saved in the database);
 *   5. the PMO overview lists the project.
 * Clean-up removes the milestone and the early-access row, so the gate organisation is left as it was.
 */
import { test, expect } from '../fixtures/evidence.js'
import { LIMITS } from '../helpers/vitals.js'
import { call, config } from '../setup/provision-lib.mjs'
import { signInAs, dismissOverlays, mustSee, mustClick, mustLoadPage, expectSaved, gateState } from './helpers.js'

const RUN = Date.now().toString().slice(-6)
const MILESTONE = `Example gate milestone ${RUN}`
const daysAgo = (n) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10)

// Database-only steps: no page is open yet, so no page scan or screenshot.
const NO_PAGE = { a11y: false, screenshot: false }
/**
 * Wait until the page has had no request running for `quietMs` (at most `maxMs`). Leaving a page with a full load
 * while it still loads cancels its requests; Firefox then runs the app's error handling and logs console errors
 * (seen 2026-12-30: the dashboard's get_user_accounts and Google Fonts, NS_BINDING_ABORTED). A person moves on
 * inside the app, so the test lets the page finish first.
 */
function trackRequests(page) {
  const running = new Set()
  let lastChange = Date.now()
  page.on('request', (r) => { running.add(r); lastChange = Date.now() })
  const done = (r) => { if (running.delete(r)) lastChange = Date.now() }
  page.on('requestfinished', done)
  page.on('requestfailed', done)
  return async (quietMs = 1500, maxMs = 30_000) => {
    const end = Date.now() + maxMs
    while (Date.now() < end) {
      if (running.size === 0 && Date.now() - lastChange >= quietMs) return
      await page.waitForTimeout(250)
    }
  }
}

/** Each run starts clean: earlier runs' warnings and the daily Check now count stay on the baseline project otherwise. */
async function clearEarlyWarning(cfg, projectId) {
  for (const t of ['early_warning_warnings', 'early_warning_measurements', 'early_warning_project_status']) {
    await call(cfg, `/rest/v1/${t}?project_id=eq.${projectId}`, { method: 'DELETE', prefer: 'return=minimal' })
  }
}

test.describe('EW-01 Early Warning', () => {
  test('early access, Check now, At risk, acknowledge, PMO overview', async ({ page, evidence }) => {
    test.setTimeout(15 * 60_000)
    const cfg = config()
    const { accountId, baselineProjectId } = gateState()
    expect(accountId, 'the gate organisation (setup-provision)').toBeTruthy()
    expect(baselineProjectId, 'the gate baseline project (setup-provision)').toBeTruthy()
    let taskId = null
    const settle = trackRequests(page)
    await clearEarlyWarning(cfg, baselineProjectId)

    try {
      await evidence.step('EW01-01 early access for the test organisation', async () => {
        await call(cfg, '/rest/v1/module_access_overrides?on_conflict=module_code,account_id', {
          method: 'POST',
          prefer: 'resolution=merge-duplicates,return=minimal',
          body: { module_code: 'early_warning', account_id: accountId, is_enabled: true, reason: 'v1365 gate EW-01' },
        })
      }, NO_PAGE)

      await evidence.step('EW01-02 an overdue milestone on the baseline project', async () => {
        const rows = await call(cfg, '/rest/v1/tasks', {
          method: 'POST',
          prefer: 'return=representation',
          body: {
            project_id: baselineProjectId,
            task_name: MILESTONE,
            is_milestone: true,
            planned_start_date: daysAgo(30),
            planned_end_date: daysAgo(20), // more than 14 days overdue = At risk (E12)
            percentage_complete: 0,
          },
        })
        taskId = rows?.[0]?.id
        expect(taskId, 'the milestone row').toBeTruthy()
      }, NO_PAGE)

      await evidence.step('EW01-03 PM: Check now shows At risk', async () => {
        await signInAs(page, 'pm')
        await dismissOverlays(page)
        await settle()
        await page.goto(`/pm/planning/early-warning?projectId=${baselineProjectId}`)
        await mustLoadPage(page, /^Early Warning$/, 'Early Warning')
        await mustClick(page.locator('main').getByRole('button', { name: /Check now/i }).first(), 'Check now')
        await mustSee(page.locator('main').getByText(/At risk/).first(), 'the At risk level')
        await mustSee(page.locator('main').getByText(MILESTONE).or(page.locator('main').getByText(/overdue/i)).first(), 'the overdue-milestone warning')
      }, { a11y: 'advisory', limitMs: LIMITS.navMs })

      await evidence.step('EW01-04 PM acknowledges the warning', async () => {
        const row = page.locator('main tr', { hasText: 'Overdue milestones' }).first()
        await mustClick(row.getByRole('button', { name: /^View / }).first(), 'the overdue-milestones warning')
        await expect(page).toHaveURL(/early-warning\/(EW|[0-9a-f-]{36})/i, { timeout: 20_000 })
        await page.locator('main textarea').first().fill('Milestone date agreed with the sponsor; recovery plan next week.')
        await mustClick(page.locator('main').getByRole('button', { name: /^Acknowledge/ }).first(), 'Acknowledge')
        await mustSee(page.getByText(/acknowledged/i).first(), 'the confirmation')
        // The warnings table has no client grants; the service key reads it to check what was really saved.
        await expectSaved('early_warning_warnings', `project_id=eq.${baselineProjectId}&signal_code=eq.schedule_overdue_milestones&acknowledged_at=not.is.null&select=id`, 'the acknowledgement')
      }, { a11y: 'advisory' })

      await evidence.step('EW01-05 PMO overview lists the project', async () => {
        // Sign the PM out first (the session lives in sessionStorage); otherwise the sign-in page sends the PM back in.
        await settle()
        await page.evaluate(() => sessionStorage.clear())
        await signInAs(page, 'pmo')
        await dismissOverlays(page)
        await settle()
        await page.goto('/pmo/planning/early-warning/overview?level=at_risk')
        await mustLoadPage(page, /Early Warning Overview/, 'Early Warning Overview')
        await mustSee(page.locator('main').getByText(/At risk/).first(), 'an At risk project')
      }, { a11y: 'advisory', limitMs: LIMITS.navMs })
    } finally {
      await clearEarlyWarning(cfg, baselineProjectId).catch(() => {})
      if (taskId) await call(cfg, `/rest/v1/tasks?id=eq.${taskId}`, { method: 'DELETE', prefer: 'return=minimal' }).catch(() => {})
      await call(cfg, `/rest/v1/module_access_overrides?module_code=eq.early_warning&account_id=eq.${accountId}&reason=eq.${encodeURIComponent('v1365 gate EW-01')}`, {
        method: 'DELETE', prefer: 'return=minimal',
      }).catch(() => {})
    }
  })
})
