/**
 * BA-01 — Benefits that survive closure end to end (v1368). Run on its own in Chromium, Firefox and Edge:
 *   npx playwright test -c e2e/playwright.config.js --project=scenarios-chromium e2e/scenarios/BA-01
 *
 *   1. the test organisation gets early access to the module (service key, as Admin would);
 *   2. a benefit is added to the baseline project;
 *   3. the PM hands it over to themself through their own session (benefits_after_closure_handover_save,
 *      real RLS), first measurement due today;
 *   4. the PM opens My benefits (Due filter), opens the benefit and records a measurement on the page;
 *      the measurement and the benefit's current value are saved;
 *   5. the PM proposes ending tracking (own session);
 *   6. the PMO opens Benefits After Closure, Awaiting confirmation, and sees the benefit.
 * Steps 3 and 5 call the client functions directly; the closure form and the end dialog are covered by unit
 * tests. Clean-up removes everything it added and puts the closure's transition status back.
 */
import { test, expect } from '../fixtures/evidence.js'
import { LIMITS } from '../helpers/vitals.js'
import { call, config, signIn, passwordFor } from '../setup/provision-lib.mjs'
import { PERSONAS } from '../setup/personas.js'
import { signInAs, dismissOverlays, mustSee, mustClick, mustLoadPage, expectSaved, gateState } from './helpers.js'

const RUN = Date.now().toString().slice(-6)
const BENEFIT_NAME = `Example gate benefit ${RUN}`
const REASON = 'v1368 gate BA-01'
const NO_PAGE = { a11y: false, screenshot: false }

/** Wait until the page has had no request running for `quietMs` (see EW-01 for why). */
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

const localDay = (offsetDays = 0) => {
  const d = new Date()
  d.setDate(d.getDate() + offsetDays)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

test.describe('BA-01 Benefits after closure', () => {
  test('handover, My benefits, record, awaiting confirmation', async ({ page, evidence }) => {
    test.setTimeout(15 * 60_000)
    const cfg = config()
    const { accountId, baselineProjectId } = gateState()
    expect(accountId, 'the gate organisation (setup-provision)').toBeTruthy()
    expect(baselineProjectId, 'the gate baseline project (setup-provision)').toBeTruthy()
    const settle = trackRequests(page)
    let benefitId = null
    let benefitRef = null
    let closure = null

    try {
      await evidence.step('BA01-01 early access for the test organisation', async () => {
        closure = (await call(cfg, `/rest/v1/project_closures?project_id=eq.${baselineProjectId}&select=id,benefits_transition_status`))?.[0] || null
        await call(cfg, '/rest/v1/module_access_overrides?on_conflict=module_code,account_id', {
          method: 'POST',
          prefer: 'resolution=merge-duplicates,return=minimal',
          body: { module_code: 'benefits_after_closure', account_id: accountId, is_enabled: true, reason: REASON },
        })
      }, NO_PAGE)

      await evidence.step('BA01-02 a benefit on the baseline project', async () => {
        const rows = await call(cfg, '/rest/v1/benefits', {
          method: 'POST',
          prefer: 'return=representation',
          body: {
            project_id: baselineProjectId,
            benefit_code: '',
            benefit_name: BENEFIT_NAME,
            benefit_description: 'Gate BA-01 test benefit.',
            benefit_category: 'operational',
            benefit_type: 'quantifiable',
            measurement_unit: 'days',
            baseline_value: 10,
            target_value: 4,
            benefit_status: 'in_progress',
            tracking_frequency: 'monthly',
          },
        })
        benefitId = rows?.[0]?.id
        expect(benefitId, 'the benefit').toBeTruthy()
        benefitRef = (await call(cfg, `/rest/v1/benefits?id=eq.${benefitId}&select=benefit_code`))?.[0]?.benefit_code || benefitId
      }, NO_PAGE)

      await evidence.step('BA01-03 PM hands the benefit over (PM session)', async () => {
        const pm = await signIn(cfg, PERSONAS.pm.email, passwordFor(PERSONAS.pm.email))
        const pmUserId = (await call(cfg, `/rest/v1/users?email=eq.${encodeURIComponent(PERSONAS.pm.email)}&select=id`))?.[0]?.id
        expect(pmUserId, 'the PM user').toBeTruthy()
        await call(cfg, '/rest/v1/rpc/benefits_after_closure_handover_save', {
          method: 'POST', apikey: cfg.anonKey, token: pm.token,
          body: {
            p_project: baselineProjectId,
            p_rows: [{ benefit_id: benefitId, owner_id: pmUserId, next_due_date: localDay(0), review_by_date: localDay(365) }],
          },
        })
        await expectSaved('benefit_aftercare', `benefit_id=eq.${benefitId}&state=eq.tracking&select=benefit_id`, 'the handover')
      }, NO_PAGE)

      await evidence.step('BA01-04 PM sees the benefit under My benefits, Due', async () => {
        await signInAs(page, 'pm')
        await dismissOverlays(page)
        await settle()
        await page.goto('/platform/benefits/my-benefits?filter=due')
        await mustLoadPage(page, /^My benefits$/, 'My benefits')
        await mustSee(page.locator('main').getByText(BENEFIT_NAME).first(), 'the handed-over benefit')
      }, { a11y: 'advisory', limitMs: LIMITS.navMs })

      await evidence.step('BA01-05 PM records a measurement on the page', async () => {
        await mustClick(page.locator('main').getByText(BENEFIT_NAME).first(), 'the benefit row')
        await mustSee(page.getByRole('heading', { name: BENEFIT_NAME }).first(), 'the benefit page')
        await mustClick(page.getByRole('button', { name: /Record a measurement/ }).first(), 'Record a measurement')
        await mustSee(page.getByRole('heading', { name: 'Record a measurement' }).first(), 'the measurement page')
        const value = page.locator('#bac-m-value')
        await value.fill('7')
        await value.press('Tab')
        await mustClick(page.getByRole('button', { name: 'Save measurement' }), 'Save measurement')
        await mustSee(page.getByText(/Measurement saved/).first(), 'the success message')
        await expectSaved('benefit_measurements', `benefit_id=eq.${benefitId}&measurement_value=eq.7&select=id`, 'the measurement')
        await expectSaved('benefits', `id=eq.${benefitId}&current_value=eq.7&select=id`, 'the current value')
      }, { a11y: 'advisory' })

      await evidence.step('BA01-06 PM proposes ending tracking (PM session)', async () => {
        const pm = await signIn(cfg, PERSONAS.pm.email, passwordFor(PERSONAS.pm.email))
        await call(cfg, '/rest/v1/rpc/benefits_after_closure_propose_end', {
          method: 'POST', apikey: cfg.anonKey, token: pm.token,
          body: { p_benefit: benefitRef, p_status: 'partially_realized', p_note: 'Gate BA-01: most of the target reached.' },
        })
        await expectSaved('benefit_aftercare', `benefit_id=eq.${benefitId}&state=eq.end_proposed&select=benefit_id`, 'the proposed end')
      }, NO_PAGE)

      await evidence.step('BA01-07 PMO sees it awaiting confirmation', async () => {
        await settle()
        await page.evaluate(() => globalThis.sessionStorage.clear())
        await signInAs(page, 'pmo')
        await dismissOverlays(page)
        await settle()
        await page.goto('/pmo/oversight/benefits-after-closure?filter=awaiting')
        await mustLoadPage(page, /^Benefits after closure$/i, 'Benefits after closure')
        await mustSee(page.locator('main').getByText(BENEFIT_NAME).first(), 'the benefit awaiting confirmation')
      }, { a11y: 'advisory', limitMs: LIMITS.navMs })
    } finally {
      const del = (p) => call(cfg, p, { method: 'DELETE', prefer: 'return=minimal' }).catch(() => {})
      if (benefitId) {
        await del(`/rest/v1/reminder_markers?record_id=eq.${benefitId}`)
        await del(`/rest/v1/benefit_aftercare_events?benefit_id=eq.${benefitId}`)
        await del(`/rest/v1/benefit_aftercare?benefit_id=eq.${benefitId}`)
        await del(`/rest/v1/benefit_measurements?benefit_id=eq.${benefitId}`)
        await del(`/rest/v1/benefits?id=eq.${benefitId}`)
      }
      await del(`/rest/v1/module_access_overrides?module_code=eq.benefits_after_closure&account_id=eq.${accountId}&reason=eq.${encodeURIComponent(REASON)}`)
      if (closure?.id) {
        await call(cfg, `/rest/v1/project_closures?id=eq.${closure.id}`, {
          method: 'PATCH', prefer: 'return=minimal', body: { benefits_transition_status: closure.benefits_transition_status },
        }).catch(() => {})
      }
    }
  })
})
