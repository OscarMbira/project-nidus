/* global fetch, process */
/**
 * DR-01 — Donor and grant reporting pack end to end (v1372). Run on its own in Chromium, Firefox and Edge:
 *   npx playwright test -c e2e/playwright.config.js --project=scenarios-chromium e2e/scenarios/DR-01
 *
 *   1. the test organisation gets early access to the module; a grant and an indicator are copied from the NGO
 *      samples (SQL v1429–v1432) onto the baseline project (service key, as the PM's register work would);
 *   2. the PM sets up the grant for donor reporting (system template, one indicator) and the periods appear;
 *   3. the PM starts the first report from the calendar, enters the figures and narratives, saves and submits;
 *   4. the PM signs off results; Approve stays blocked without a comment;
 *   5. the PMO admin signs off the figures; the report is approved and the Grant Register and Results Framework move on;
 *   6. the PMO admin sees the grant on the overview;
 *   7. Simulator (when served): the learner opens Donor Reports.
 * Clean-up removes everything it added.
 */
import { test, expect } from '../fixtures/evidence.js'
import { LIMITS } from '../helpers/vitals.js'
import { call, config } from '../setup/provision-lib.mjs'
import { PERSONAS } from '../setup/personas.js'
import { randomUUID } from 'node:crypto'
import { newWindow } from '../helpers/window.js'
import { signInAs, dismissOverlays, mustSee, mustClick, mustLoadPage, expectSaved, gateState } from './helpers.js'

const RUN = Date.now().toString().slice(-6)
const GRANT_REF = `DR01-GRANT-${RUN}`
const GRANT = `Example gate water grant ${RUN}`
const INDICATOR = `Example gate people with safe water ${RUN}`
const REASON = 'v1372 gate DR-01'
const NARRATIVE = 'Drilling finished a month early because the dry season started late; spare-parts supply is the main challenge for the next period.'
const NO_PAGE = { a11y: false, screenshot: false }
// A fetch cut off when the page changes (Firefox logs the workspace lookup during sign-in; also allowed in PE-01).
// Firefox logs an aborted Google Fonts download when the page navigates mid-load (external CDN, not app code).
const NAV_ABORT = [/^Error$/, /\[accountResolution\] getAccessibleWorkspaces/, /downloadable font: download failed/]
const SAMPLE_GRANT = '00000000-0000-4000-c208-000000000001'
const SAMPLE_INDICATOR = '00000000-0000-4000-c20e-000000000002'
const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10)

async function servedOrNoted(url, app) {
  const up = await fetch(url).then((r) => r.ok || r.status < 500).catch(() => false)
  if (up) return true
  if (process.env.E2E_GATE_MODE === 'full') throw new Error(`${app} is not served at ${url}`)
  test.info().annotations.push({ type: 'note', description: `${app} not served in this smoke run (${url}) — checked in the full gate` })
  return false
}

const userRow = async (cfg, who) =>
  (await call(cfg, `/rest/v1/users?email=eq.${encodeURIComponent(PERSONAS[who].email)}&select=id,auth_user_id`))?.[0]

/** A copy of a sample register record on the gate project (every NOT NULL column comes with the copy). */
function copyRecord(sample, patch) {
  const row = { ...sample, ...patch }
  for (const k of ['root_record_id', 'parent_record_id', 'moved_to_history_at', 'archived_at', 'archived_by', 'deleted_at', 'deleted_by',
    'authorised_at', 'authorised_by', 'created_from_template_id', 'created_from_template_version']) row[k] = null
  row.is_deleted = false
  row.created_at = new Date().toISOString()
  row.updated_at = row.created_at
  return row
}

test.describe('DR-01 Donor and grant reporting', () => {
  test('grant set-up, report capture, two sign-offs, register write-back, overview, practice page', async ({ page, browser, evidence }) => {
    test.setTimeout(12 * 60_000)
    const cfg = config()
    const { accountId, baselineProjectId } = gateState()
    expect(accountId, 'the gate organisation (setup-provision)').toBeTruthy()
    expect(baselineProjectId, 'the gate baseline project (setup-provision)').toBeTruthy()
    const grantId = randomUUID()
    const indicatorId = randomUUID()
    let simAccount = null
    let reportId = null
    const base = '/pm/reporting/donor-reports'
    const q = `projectId=${baselineProjectId}`

    try {
      await evidence.step('DR01-01 early access; a grant and an indicator on the baseline project', async () => {
        await call(cfg, '/rest/v1/module_access_overrides?on_conflict=module_code,account_id', {
          method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
          body: { module_code: 'donor_reporting', account_id: accountId, is_enabled: true, reason: REASON },
        })
        const [grant] = (await call(cfg, `/rest/v1/local_register_records?id=eq.${SAMPLE_GRANT}&select=*`)) || []
        const [ind] = (await call(cfg, `/rest/v1/local_register_records?id=eq.${SAMPLE_INDICATOR}&select=*`)) || []
        expect(grant && ind, 'the NGO sample grant and indicator (SQL v1429–v1432)').toBeTruthy()
        await call(cfg, '/rest/v1/local_register_records', {
          method: 'POST', prefer: 'return=minimal',
          body: [
            copyRecord(grant, {
              id: grantId, display_id: GRANT_REF, title: GRANT, record_project_id: baselineProjectId, project_id: baselineProjectId, account_id: accountId,
              field_values: { donor: 'Example Foundation', amount_awarded: 1000000, spent: 100000, start_date: day(-200), end_date: day(160),
                              budget_lines: 'Staff\t600,000\t60,000\nTravel\t400,000\t40,000', reports_submitted: 0 },
            }),
            copyRecord(ind, {
              id: indicatorId, display_id: `DR01-IND-${RUN}`, title: INDICATOR, record_project_id: baselineProjectId, project_id: baselineProjectId, account_id: accountId,
              field_values: { indicator_code: `IND-${RUN}`, baseline_value: 0, target_value: 1000, current_value: 200 },
            }),
          ],
        })
      }, NO_PAGE)

      await evidence.step('DR01-02 the PM sets up the grant; the periods appear', async () => {
        await signInAs(page, 'pm')
        await dismissOverlays(page)
        await page.goto(`${base}/grants/new?${q}&grant=${GRANT_REF}`)
        await mustLoadPage(page, /Set up a grant for donor reporting/, 'the grant set-up page')
        // The grant is pre-selected in a dropdown; option text is not "visible", so read the selected value.
        const grantSelect = page.locator('#dr-grant')
        await expect(grantSelect, 'the chosen grant').toHaveValue(grantId, { timeout: 15_000 })
        await mustClick(page.getByRole('checkbox', { name: new RegExp(INDICATOR) }), 'the indicator')
        await mustClick(page.getByRole('button', { name: 'Save', exact: true }), 'Save')
        await mustClick(page.getByRole('button', { name: 'OK', exact: true }), 'OK', 60_000)
        const s = await expectSaved('donor_grant_setups', `grant_record_id=eq.${grantId}&is_deleted=eq.false&select=id`, 'the set-up', 30_000)
        const setupId = s?.[0]?.id
        expect(setupId, 'the set-up row').toBeTruthy()
        const periods = (await call(cfg, `/rest/v1/donor_report_periods?setup_id=eq.${setupId}&select=period_number&order=period_number`)) || []
        expect(periods.length, 'two six-monthly periods').toBe(2)
      }, { a11y: 'advisory', limitMs: LIMITS.navMs, allowConsole: NAV_ABORT })

      await evidence.step('DR01-03 the PM starts, fills in, saves and submits the first report', async () => {
        await page.goto(`${base}?${q}&tab=calendar`)
        await mustLoadPage(page, /Donor reports/, 'Donor reports')
        await mustClick(page.getByRole('row', { name: new RegExp(GRANT) }).first().getByRole('button', { name: 'Start report' }), 'Start report')
        await mustLoadPage(page, /Edit /, 'the report form')
        await page.getByLabel(new RegExp(`This period for ${INDICATOR}`)).fill('150')
        await page.getByLabel('Spending this period on Staff').fill('110000')
        await page.getByLabel('Spending this period on Travel').fill('0')
        for (const key of ['summary', 'progress', 'lessons', 'next_period']) {
          const box = page.locator(`#dr-n-${key}`)
          if (await box.count()) await box.fill(NARRATIVE)
        }
        await mustClick(page.getByRole('button', { name: 'Save draft' }), 'Save draft')
        await mustClick(page.getByRole('button', { name: 'OK', exact: true }), 'OK', 60_000)
        await mustClick(page.getByRole('button', { name: 'Submit', exact: true }), 'Submit')
        await mustClick(page.getByRole('dialog').getByRole('button', { name: 'Submit', exact: true }), 'confirm Submit')
        await mustClick(page.getByRole('button', { name: 'OK', exact: true }), 'OK', 60_000)
        const r = await expectSaved('donor_reports', `project_id=eq.${baselineProjectId}&status=eq.submitted&select=id`, 'the submitted report', 30_000)
        reportId = r?.[0]?.id
        expect(reportId, 'the report row').toBeTruthy()
      }, { a11y: 'advisory', limitMs: LIMITS.navMs, allowConsole: NAV_ABORT })

      await evidence.step('DR01-04 the PM signs off results; Approve needs a comment', async () => {
        expect(page.url(), 'the report opens on /donor-reports/<ref>').toMatch(/\/donor-reports\/[^/?]+(\?.*)?$/)
        await mustClick(page.getByRole('button', { name: 'Decide' }).first(), 'Decide (results)')
        const approve = page.getByRole('button', { name: 'Approve', exact: true })
        await expect(approve, 'Approve needs a comment').toBeDisabled()
        await page.locator('#dr-decide-results').fill('Indicator figures match the field monitoring reports.')
        await mustClick(approve, 'Approve')
        await mustClick(page.getByRole('button', { name: 'OK', exact: true }), 'OK', 60_000)
        await expectSaved('donor_report_approvals', `report_id=eq.${reportId}&kind=eq.results&decision=eq.approved&select=id`, 'the results sign-off', 30_000)
      }, { a11y: 'advisory', limitMs: LIMITS.navMs, allowConsole: NAV_ABORT })

      await evidence.step('DR01-05 the PMO admin signs off the figures; the registers move on', async () => {
        const ctx = await newWindow(browser, { baseURL: process.env.E2E_PLATFORM_URL || 'http://localhost:5173' })
        const pp = await ctx.newPage()
        try {
          await signInAs(pp, 'pmo')
          await dismissOverlays(pp)
          // A PMO-only person cannot open /pm/*: the overview opens the waiting report at /donor-reports/<ref> (v1740).
          await pp.goto('/pmo/oversight/donor-reporting')
          await mustLoadPage(pp, /Donor reporting overview/, 'the overview')
          await mustClick(pp.getByRole('row', { name: new RegExp(GRANT) }).first(), 'the grant row')
          await pp.waitForURL(/\/donor-reports\/[^/?]+(\?.*)?$/, { timeout: 30_000 })
          await mustSee(pp.getByText('Sign-off').first(), 'the sign-off section')
          await mustClick(pp.getByRole('button', { name: 'Decide' }).first(), 'Decide (finance)')
          await pp.locator('#dr-decide-finance').fill('Spending matches the finance system for the period.')
          await mustClick(pp.getByRole('button', { name: 'Approve', exact: true }), 'Approve')
          await mustSee(pp.getByText(/Grant Register and Results Framework are updated/).first(), 'the approval message', 60_000)
          await mustClick(pp.getByRole('button', { name: 'OK', exact: true }), 'OK', 60_000)
        } finally {
          await ctx.close()
        }
        await expectSaved('donor_reports', `id=eq.${reportId}&status=eq.approved&select=id`, 'the approved report', 30_000)
        const [g] = (await call(cfg, `/rest/v1/local_register_records?id=eq.${grantId}&select=field_values`)) || []
        expect(Number(g?.field_values?.spent), 'grant spent = 100,000 + 110,000').toBe(210000)
        expect(Number(g?.field_values?.reports_submitted)).toBe(1)
        const [i] = (await call(cfg, `/rest/v1/local_register_records?id=eq.${indicatorId}&select=field_values`)) || []
        expect(Number(i?.field_values?.current_value), 'indicator = 200 + 150').toBe(350)
      }, { a11y: 'advisory', limitMs: LIMITS.navMs, allowConsole: NAV_ABORT })

      await evidence.step('DR01-06 the PMO admin sees the grant on the overview', async () => {
        const ctx = await newWindow(browser, { baseURL: process.env.E2E_PLATFORM_URL || 'http://localhost:5173' })
        const pp = await ctx.newPage()
        try {
          await signInAs(pp, 'pmo')
          await dismissOverlays(pp)
          await pp.goto('/pmo/oversight/donor-reporting')
          await mustLoadPage(pp, /Donor reporting overview/, 'the overview')
          await mustSee(pp.getByText(GRANT).first(), 'the grant on the overview')
        } finally {
          await ctx.close()
        }
      }, { a11y: 'advisory', allowConsole: NAV_ABORT })

      await evidence.step('DR01-07 Simulator: the learner opens Donor Reports', async () => {
        const simUrl = process.env.E2E_SIMULATOR_URL || 'http://localhost:5174'
        if (!(await servedOrNoted(simUrl, 'Simulator'))) return
        const learner = await userRow(cfg, 'learner')
        simAccount = (await call(cfg, `/rest/v1/accounts?owner_user_id=eq.${learner?.id}&select=id`))?.[0]?.id || null
        if (simAccount) {
          await call(cfg, '/rest/v1/module_access_overrides?on_conflict=module_code,account_id', {
            method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
            body: { module_code: 'donor_reporting', account_id: simAccount, is_enabled: true, reason: REASON },
          })
        }
        const ctx = await newWindow(browser, { baseURL: simUrl, serviceWorkers: 'block' })
        const sp = await ctx.newPage()
        try {
          await signInAs(sp, 'learner', { path: '/simulator/login', button: /Sign in to Simulator/i, requireSidebar: false })
          await dismissOverlays(sp)
          await sp.goto('/simulator/practice-donor-reports')
          await mustLoadPage(sp, /Donor reports/, 'Donor reports')
        } finally {
          await ctx.close()
        }
      }, { a11y: 'advisory', allowConsole: NAV_ABORT })
    } finally {
      const del = (p) => call(cfg, p, { method: 'DELETE', prefer: 'return=minimal' }).catch(() => {})
      const setups = ((await call(cfg, `/rest/v1/donor_grant_setups?grant_record_id=eq.${grantId}&select=id`).catch(() => [])) || []).map((s) => s.id)
      for (const id of setups) {
        const reports = ((await call(cfg, `/rest/v1/donor_reports?setup_id=eq.${id}&select=id`).catch(() => [])) || []).map((r) => r.id)
        for (const r of reports) {
          await del(`/rest/v1/notifications?related_entity_id=eq.${r}`)
          await del(`/rest/v1/background_job_queue?dedupe_key=like.*${r}*`)
        }
        await del(`/rest/v1/donor_grant_setups?id=eq.${id}`) // reports, periods, values and sign-offs cascade
      }
      await del(`/rest/v1/local_register_records?id=in.(${grantId},${indicatorId})`)
      await del(`/rest/v1/module_access_overrides?module_code=eq.donor_reporting&account_id=eq.${accountId}&reason=eq.${encodeURIComponent(REASON)}`)
      if (simAccount) await del(`/rest/v1/module_access_overrides?module_code=eq.donor_reporting&account_id=eq.${simAccount}&reason=eq.${encodeURIComponent(REASON)}`)
    }
  })
})
