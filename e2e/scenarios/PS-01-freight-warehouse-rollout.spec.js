/**
 * PS-01 — Example Freight Ltd: warehouse management system rollout (v1360 S3; rewritten S10 G3).
 * Scenario: Documentation/Production_Readiness_Case_Studies/scenarios/PS-01_*.md
 *
 * Every step asserts: the real page (route + heading, mustLoadPage), the action, the success message, and what was
 * saved in the database (service key). Steps are soft so one failure does not hide the rest; the test fails at the
 * end if any step failed (assertNoProblems).
 */
import { newWindow } from '../helpers/window.js'
import { test, expect } from '../fixtures/evidence.js'
import { LIMITS } from '../helpers/vitals.js'
import { collectSidebarLinks } from '../crawler/sidebar.js'
import {
  signInPm,
  signInSponsor,
  signInMember,
  signInLearner,
  expectSuccessAndDismiss,
  mustSee,
  mustClick,
  mustLoadPage,
  openDialog,
  saved,
  expectSaved,
  gateState,
  fillRequiredFields,
  fillFlaggedFields,
  createRiskViaWizard,
  inputByLabel,
  createProjectViaForm,
  withWindowShot,
  signInAs,
  dismissOverlays,
} from './helpers.js'

const RUN = Date.now().toString().slice(-6)
const PROJECT_NAME = `WMS Rollout ${RUN}`
const PLATFORM_URL = process.env.E2E_PLATFORM_URL || 'http://localhost:5173'
const SIM_URL = process.env.E2E_SIMULATOR_URL || 'http://localhost:5174'
const enc = encodeURIComponent

/** Pages this scenario uses, and the sidebar must offer them to the PM (no page reachable only by typing a URL). */
const SIDEBAR_PAGES = [
  '/pm/projects/create', '/platform/project-details', '/pm/initiation/business-case', '/pm/initiation/project-charter',
  '/platform/project-team/team-structure', '/platform/schedule/activities', '/platform/schedule/critical-path',
  '/platform/planning/baselines', '/platform/resources/levelling', '/pm/controls/risk-register',
  '/platform/schedule/risk-analysis', '/platform/change-requests', '/platform/timesheets/team',
  '/pm/controls/lessons-log', '/platform/billing/clients', '/platform/billing/rate-cards',
  '/platform/billing/invoices', '/platform/billing/revenue',
]

test.describe('PS-01 Example Freight warehouse rollout', () => {
  test('Core PM life: project → schedule → risk → change → time → billing → close', async ({ page, evidence, browser }) => {
    test.setTimeout(45 * 60_000)
    const soft = { soft: true, a11y: 'advisory' }

    // ── 01 Sign in as PM ────────────────────────────────────────────────────
    await evidence.step('PS01-01 PM sign in', async () => {
      await signInPm(page)
      await mustSee(page.locator('aside[aria-label="Sidebar navigation"]'), 'the app sidebar')
    }, { limitMs: LIMITS.navMs })

    await evidence.step('PS01-00 the sidebar offers every page this scenario uses', async () => {
      const links = await collectSidebarLinks(page)
      const paths = new Set(links.map((l) => l.path.split('?')[0]))
      const missing = SIDEBAR_PAGES.filter((p) => !paths.has(p))
      expect(missing, `pages missing from the PM sidebar: ${missing.join(', ')}`).toEqual([])
    }, soft)

    // ── 02 Create project ───────────────────────────────────────────────────
    await evidence.step('PS01-02 create project (empty save refused, then valid save)', async () => {
      await createProjectViaForm(page, PROJECT_NAME, 'Warehouse management system rollout for the London, Dubai and Singapore hubs.')
    }, { ...soft, limitMs: LIMITS.saveMs })

    // ── 03 Project Details ──────────────────────────────────────────────────
    await evidence.step('PS01-03 project details: tabs and audit', async () => {
      await page.goto('/platform/project-details')
      await mustLoadPage(page, /^Project Details$/, 'Project Details')
      await mustClick(page.getByRole('tab', { name: /Objectives & Success/i }), 'the Objectives & Success tab')
      await mustClick(page.getByRole('tab', { name: /Audit details/i }), 'the Audit details tab')
      await mustSee(page.getByText(/Record history/i).first(), 'the Record history card')
    }, soft)

    // ── 04 Business Case ────────────────────────────────────────────────────
    await evidence.step('PS01-04 business case: create', async () => {
      await page.goto('/pm/initiation/business-case')
      await mustLoadPage(page, /^Business Cases$/, 'Business Cases')
      await mustClick(page.locator('main').getByRole('button', { name: /New Business Case/i }).first(), 'New Business Case')
      await mustLoadPage(page, /New Business Case/i, 'New Business Case')
      const title = `WMS business case ${RUN}`
      await page.getByPlaceholder(/clear, concise title for this business case/i) /* F44: label not linked */.fill(title)
      await mustClick(page.getByRole('button', { name: /^Create Business Case$/ }), 'Create Business Case')
      await expectSuccessAndDismiss(page, { timeout: 30_000 })
      await expectSaved('business_cases', `case_title=eq.${enc(title)}&select=id`, 'the business case')
    }, { ...soft, limitMs: LIMITS.saveMs })

    // ── 05 Charter + export menu ────────────────────────────────────────────
    await evidence.step('PS01-05 project charter: create page and export menu', async () => {
      await page.goto('/pm/initiation/project-charter')
      await mustLoadPage(page, /^Project Charter$/, 'Project Charter')
      await mustClick(page.locator('main').getByRole('button', { name: /Create Charter/i }).first(), 'Create Charter')
      await mustLoadPage(page, /Create Project Charter/i, 'Create Project Charter')
      await mustClick(page.locator('main').getByRole('button', { name: /^Export$/ }), 'Export')
      for (const format of [/Word/i, /PDF/i, /Excel/i]) await mustSee(page.getByRole('menuitem', { name: format }).or(page.getByRole('button', { name: format })).first(), `export format ${format}`)
      await page.keyboard.press('Escape')
    }, soft)

    // ── 06 Project Team ─────────────────────────────────────────────────────
    await evidence.step('PS01-06 project team shows PM, Sponsor and Analyst', async () => {
      await page.goto('/platform/project-team/team-structure')
      await mustLoadPage(page, /^Team Structure$/, 'Team Structure')
      for (const who of ['Project Manager', 'Project Sponsor', 'Business Analyst']) {
        await mustSee(page.locator('main').getByText(who, { exact: true }).first(), `${who} in the team`)
      }
    }, soft)

    // ── 07 Schedule tasks ───────────────────────────────────────────────────
    const tasks = [
      { name: `Discovery kick-off ${RUN}`, days: 5 },
      { name: `Data migration ${RUN}`, days: 10 },
      { name: `Go-live ${RUN}`, days: 0, milestone: true },
    ]
    await evidence.step('PS01-07 new task opens a routed page; empty save refused', async () => {
      await page.goto('/platform/schedule/activities')
      await mustLoadPage(page, /^Tasks$/, 'Tasks')
      await mustClick(page.locator('main').getByRole('button', { name: /^New task$/ }).or(page.locator('main').getByRole('link', { name: /^New task$/ })).first(), 'New task')
      await expect(page, 'task create is a routed page (rule 65)').toHaveURL(/\/schedule\/tasks\/new/)
      await mustLoadPage(page, /^New task$/, 'New task')
      await mustClick(page.getByRole('button', { name: /^Save$/ }), 'Save')
      await expect(openDialog(page).filter({ hasText: /created/i })).toHaveCount(0)
      await mustSee(page.getByText(/name/i).filter({ hasText: /required|enter|give/i }).first(), 'the task name message')
    }, soft)

    for (const t of tasks) {
      await evidence.step(`PS01-07 task ${t.name}`, async () => {
        await page.goto('/platform/schedule/tasks/new')
        await mustLoadPage(page, /^New task$/, 'New task')
        await inputByLabel(page, /Task name/i).fill(t.name)
        if (t.milestone) {
          await mustClick(page.getByRole('tab', { name: /^Schedule$/ }), 'the Schedule tab')
          const ms = inputByLabel(page, /milestone/i)
          await mustSee(ms, 'the milestone switch')
          await ms.check()
        } else {
          await mustClick(page.getByRole('tab', { name: /^Schedule$/ }), 'the Schedule tab')
          await inputByLabel(page, /Duration/i).fill(String(t.days))
        }
        await mustClick(page.getByRole('button', { name: /^Save$/ }), 'Save')
        await expectSuccessAndDismiss(page, { timeout: 30_000 })
        const [row] = await expectSaved('tasks', `task_name=eq.${enc(t.name)}&select=id,task_code,is_milestone,estimated_duration_days`, t.name)
        expect(row.task_code, 'the task got a reference').toBeTruthy()
        if (t.milestone) expect(row.is_milestone, 'saved as a milestone').toBe(true)
        else expect(Number(row.estimated_duration_days), 'duration saved').toBe(t.days)
      }, { ...soft, limitMs: LIMITS.saveMs })
    }

    // ── 08 Critical path / Plan sheet ───────────────────────────────────────
    await evidence.step('PS01-08 critical path and plan sheet load', async () => {
      await page.goto('/platform/schedule/critical-path')
      await mustLoadPage(page, /^Critical path$/i, 'Critical path')
      await page.goto('/platform/schedule/gantt')
      await mustLoadPage(page, /^Plan Sheet$/i, 'Plan Sheet')
    }, { ...soft, limitMs: LIMITS.listMs })

    // ── 09 Baselines ────────────────────────────────────────────────────────
    await evidence.step('PS01-09 save a schedule baseline', async () => {
      const before = (await saved('project_baselines', 'select=id&is_deleted=eq.false')).length
      await page.goto('/platform/planning/baselines')
      await mustLoadPage(page, /^Baselines$/, 'Baselines')
      await mustClick(page.locator('main').getByRole('button', { name: /^Schedule Baseline$/ }), 'the Schedule Baseline tab')
      await mustClick(page.locator('main').getByRole('button', { name: /New Schedule Baseline/i }), 'New Schedule Baseline')
      await page.getByPlaceholder(/Baseline name/i).fill(`Approved plan ${RUN}`)
      await fillRequiredFields(page.locator('main'))
      await mustClick(page.locator('main').getByRole('button', { name: /^Create$/ }), 'Create')
      await expectSuccessAndDismiss(page, { timeout: 30_000 })
      const after = (await saved('project_baselines', 'select=id&is_deleted=eq.false')).length
      expect(after, 'a baseline row was saved').toBeGreaterThan(before)
    }, soft)

    // ── 10 Level resources ──────────────────────────────────────────────────
    await evidence.step('PS01-10 level resources: build a proposal', async () => {
      await page.goto('/platform/resources/levelling')
      await mustLoadPage(page, /Level resources/i, 'Level resources')
      await mustClick(page.getByRole('button', { name: /^Build proposal$/ }), 'Build proposal')
      await mustSee(page.locator('main').getByText(/proposal|moves?|no (clashes|over-?allocation|changes)|nothing to (move|level)|already level/i).first(), 'the proposal result', 60_000)
    }, soft)

    // ── 11 New risk ─────────────────────────────────────────────────────────
    const riskTitle = `Vendor data migration slips ${RUN}`
    let riskRow = null
    await evidence.step('PS01-11 create risk (wizard)', async () => {
      await page.goto('/pm/controls/risk-register')
      await mustLoadPage(page, /^Risk Register$/, 'Risk Register')
      await mustClick(page.locator('main').getByRole('button', { name: /^Add Risk$/ }), 'Add Risk')
      await createRiskViaWizard(page, riskTitle)
      ;[riskRow] = await expectSaved('risks', `risk_title=eq.${enc(riskTitle)}&select=id,risk_code,record_status`, 'the risk', 45_000)
      expect(riskRow.risk_code, 'the risk got a reference').toBeTruthy()
    }, { ...soft, limitMs: LIMITS.saveMs })

    // ── 12 Risk analysis ────────────────────────────────────────────────────
    await evidence.step('PS01-12 risk analysis: run', async () => {
      await page.goto('/platform/schedule/risk-analysis')
      await mustLoadPage(page, /^Risk analysis$/, 'Risk analysis')
      await mustClick(page.locator('main').getByRole('link', { name: /^Run$/ }).or(page.locator('main').getByRole('button', { name: /^Run$/ })).or(page.locator('main').getByRole('tab', { name: /^Run$/ })).first(), 'the Run tab')
      await mustClick(page.getByRole('button', { name: /^Run analysis$/ }), 'Run analysis')
      // The run is saved with a reference (rule 16 modal, e.g. QRA-002); close it before reading the results.
      await expectSuccessAndDismiss(page, { timeout: 60_000 })
      await mustSee(page.locator('main').getByText(/P50|P80|50\s?%|80\s?%/).first(), 'P50 / P80 results', 30_000)
    }, { ...soft, limitMs: 20_000 })

    // ── 13–14 Approval (rule 53) ────────────────────────────────────────────
    await evidence.step('PS01-13/14 risk approval: locked while pending; sponsor needs notes', async () => {
      if (!riskRow) throw new Error('No risk from step 11')
      const [r] = await saved('risks', `id=eq.${riskRow.id}&select=record_status`)
      if (r.record_status !== 'unauthorised') {
        test.info().annotations.push({ type: 'note', description: `Risk saved as "${r.record_status}" — no approval chain applies to risks in the test organisation; steps 13–14 have nothing to approve.` })
        return
      }
      await page.goto('/pm/controls/risk-register')
      await mustSee(page.locator('fieldset[disabled]').first(), 'read-only fields while waiting for approval')
      const ctx = await newWindow(browser, { baseURL: PLATFORM_URL, serviceWorkers: 'block' })
      try {
        const ap = await ctx.newPage()
        await signInSponsor(ap)
        await ap.goto('/platform/pm/authorisation/queue')
        await mustSee(ap.getByText(riskTitle).first(), 'the risk in Pending My Approval', 30_000)
        await mustClick(ap.getByText(riskTitle).first(), 'the pending risk')
        const approve = ap.getByRole('button', { name: /^Approve$/ }).first()
        await mustSee(approve, 'Approve')
        await expect(approve, 'Approve is disabled while the justification is empty (rule 53)').toBeDisabled()
        await ap.getByLabel(/justification|comment|notes/i).or(ap.locator('textarea')).first().fill('Approved — mitigation accepted for the WMS cutover.')
        await mustClick(approve, 'Approve')
        await expectSuccessAndDismiss(ap)
        const [after] = await saved('risks', `id=eq.${riskRow.id}&select=record_status`)
        expect(after.record_status, 'the risk is no longer pending').not.toBe('unauthorised')
      } finally {
        await ctx.close()
      }
    }, soft)

    // ── 15 Change request ───────────────────────────────────────────────────
    await evidence.step('PS01-15 create change request', async () => {
      const title = `Add RFID scanners ${RUN}`
      await page.goto('/platform/change-requests')
      await mustLoadPage(page, /^Change Management$/, 'Change Management')
      await mustClick(page.locator('main').getByRole('button', { name: /^Change Requests$/ }), 'the Change Requests tab')
      await mustClick(page.locator('main').getByRole('button', { name: /^(New Request|Submit Change Request)$/ }).first(), 'New Request')
      await inputByLabel(page, /Change Title/i).fill(title)
      await fillRequiredFields(page.locator('main'))
      await mustClick(page.getByRole('button', { name: /^Submit Request$/ }), 'Submit Request')
      await expectSaved('change_requests', `change_title=eq.${enc(title)}&select=id,change_reference`, 'the change request', 30_000)
    }, { ...soft, limitMs: LIMITS.saveMs })

    // ── 17 Analyst timesheet ────────────────────────────────────────────────
    await evidence.step('PS01-17 analyst logs time; more than 24 hours refused', async () => {
      // timesheet_entries.user_id holds the sign-in (auth) id, not the profile id (v1172).
      const memberId = gateState().personas?.member?.authUserId
      const ctx = await newWindow(browser, { baseURL: PLATFORM_URL, serviceWorkers: 'block' })
      try {
        const mp = await ctx.newPage()
        await withWindowShot(mp, 'analyst time entry', async () => {
        await signInMember(mp)
        // The timesheet list opens the form with its project; without one the form refuses the save (F55).
        await mp.goto(`/platform/timesheets/new?projectId=${gateState().baselineProjectId}`)
        await mustLoadPage(mp, /^Time Entry$/, 'Time Entry')
        const before = (await saved('timesheet_entries', `user_id=eq.${memberId}&is_deleted=eq.false&select=id`)).length
        await inputByLabel(mp, /^Hours/i).fill('25')
        await mustClick(mp.getByRole('button', { name: /^Save as Draft$/ }), 'Save as Draft')
        await expect(openDialog(mp).filter({ hasText: /created|saved/i })).toHaveCount(0)
        expect((await saved('timesheet_entries', `user_id=eq.${memberId}&is_deleted=eq.false&select=id`)).length, '25 hours in a day is refused').toBe(before)
        await inputByLabel(mp, /^Hours/i).fill('8')
        await mustClick(mp.getByRole('button', { name: /^Save as Draft$/ }), 'Save as Draft')
        await expectSuccessAndDismiss(mp)
        const after = await expectSaved('timesheet_entries', `user_id=eq.${memberId}&project_id=eq.${gateState().baselineProjectId}&is_deleted=eq.false&hours_worked=eq.8&select=id`, 'the 8-hour entry')
        expect(after.length).toBeGreaterThan(0)
        })
      } finally {
        await ctx.close()
      }
    }, soft)

    // ── 18 Team timesheets ──────────────────────────────────────────────────
    await evidence.step('PS01-18 team timesheets', async () => {
      await page.goto('/platform/timesheets/team')
      await mustLoadPage(page, /^Team Timesheets$/, 'Team Timesheets')
    }, soft)

    // ── 19–22 Billing ───────────────────────────────────────────────────────
    for (const [n, path, heading] of [
      ['19', '/platform/billing/clients', /Clients/i],
      ['20', '/platform/billing/rate-cards', /Rate cards/i],
      ['21', '/platform/billing/invoices', /invoices/i],
      ['22', '/platform/billing/revenue', /Revenue/i],
    ]) {
      await evidence.step(`PS01-${n} billing ${path.split('/').pop()}`, async () => {
        await page.goto(path)
        await mustLoadPage(page, heading, path)
      }, soft)
    }

    // v1360 F34 (owner decision 2026-12-04): finance works inside projects with the project sidebar (SQL v1677).
    await evidence.step('PS01-22b finance user: billing pages in the project sidebar', async () => {
      const ctx = await newWindow(browser, { baseURL: PLATFORM_URL })
      try {
        const fp = await ctx.newPage()
        await withWindowShot(fp, 'finance sidebar', async () => {
          await signInAs(fp, 'finance')
          await dismissOverlays(fp)
          await fp.goto(`/pm/dashboard?projectId=${gateState().baselineProjectId}`)
          const paths = new Set((await collectSidebarLinks(fp)).map((l) => l.path.split('?')[0]))
          const want = ['/platform/billing/clients', '/platform/billing/rate-cards', '/platform/billing/tax-codes',
            '/platform/billing/invoices', '/platform/billing/revenue']
          const missing = want.filter((p) => !paths.has(p))
          expect(missing, `finance pages missing from the finance user's project sidebar: ${missing.join(', ')}`).toEqual([])
          await fp.goto('/platform/billing/clients')
          await mustLoadPage(fp, /Clients/i, 'Clients')
        })
      } finally {
        await ctx.close()
      }
    }, soft)

    // ── 23 Lessons learned ──────────────────────────────────────────────────
    await evidence.step('PS01-23 add a lesson', async () => {
      const title = `Vendor cutover windows need a buffer ${RUN}`
      await page.goto('/pm/controls/lessons-log')
      await mustLoadPage(page, /^Lessons Log$/, 'Lessons Log')
      await mustClick(page.locator('main').getByRole('tab', { name: /^Log$/ }).or(page.locator('main').getByRole('button', { name: /^Log$/ })).first(), 'the Log tab')
      await mustClick(page.locator('main').getByRole('button', { name: /^Add Lesson$/ }), 'Add Lesson')
      await mustLoadPage(page, /Add New Lesson/i, 'Add New Lesson')
      await inputByLabel(page, /Lesson Title/i).fill(title)
      // Category has no `required` attribute and the form shows no message when it is blank (F57): pick one here.
      await inputByLabel(page, /^Category/).selectOption({ index: 1 })
      await fillRequiredFields(page.locator('main'))
      const save = page.getByRole('button', { name: /^Save Lesson$/ })
      await mustClick(save, 'Save Lesson')
      // Required list fields ("What happened" …) open their tab with "… is required" or "… at least 50 characters":
      // add a line long enough, save again.
      for (let round = 0; round < 8; round += 1) {
        const required = page.locator('main').getByText(/(is|are) required$|must be at least \d+ characters/).first()
        if (!(await required.isVisible({ timeout: 2_000 }).catch(() => false))) break
        // Plain fields first (Category has no `required` attribute, only a "… is required" message).
        if (await fillFlaggedFields(page)) { await mustClick(save, 'Save Lesson'); continue }
        const add = page.locator('main').getByRole('button', { name: /^\+?\s*Add$/ }).first()
        const line = add.locator('xpath=preceding::input[not(@type="hidden")][1]')
        if (!(await line.isVisible().catch(() => false))) break
        await line.fill(`The vendor cutover window was too short to finish data checks (${RUN})`)
        await add.click()
        await mustClick(save, 'Save Lesson')
      }
      await expectSuccessAndDismiss(page, { timeout: 30_000 })
      await expectSaved('lessons_learned', `lesson_title=eq.${enc(title)}&select=id`, 'the lesson')
    }, { ...soft, limitMs: LIMITS.saveMs })

    // ── 24 Closure ──────────────────────────────────────────────────────────
    await evidence.step('PS01-24 project closure page', async () => {
      const { baselineProjectId } = gateState()
      await page.goto(`/platform/projects/${baselineProjectId}/closure`)
      await mustLoadPage(page, /Closing Project/i, 'Closing Project')
      await mustSee(page.locator('main').getByRole('button', { name: /^Closure$/ }), 'the Closure tab')
    }, soft)

    // ── 25 Simulator parity smoke ───────────────────────────────────────────
    await evidence.step('PS01-25 simulator: learner signs in and reaches a practice page', async () => {
      const ctx = await newWindow(browser, { baseURL: SIM_URL, serviceWorkers: 'block' })
      try {
        const sp = await ctx.newPage()
        await withWindowShot(sp, 'Simulator learner', async () => {
          await signInLearner(sp)
          await expect(sp).not.toHaveURL(/\/login/i)
          // A development server compiles the learner's first page on demand; allow for that.
          await mustSee(sp.locator('main h1, main h2').first(), 'a page heading in the Simulator', 45_000)
          const text = await sp.locator('body').innerText()
          expect(text, 'no crash screen').not.toMatch(/Something went wrong|Page failed to load|Module unavailable/i)
        })
      } finally {
        await ctx.close()
      }
    }, soft)

    // v1360 S10 G1: soft steps let the scenario run to the end; any failed or blocking step fails the test here.
    evidence.assertNoProblems()
  })
})
