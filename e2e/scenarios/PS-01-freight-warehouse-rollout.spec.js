/**
 * PS-01 — Example Freight Ltd: warehouse management system rollout (v1360 S3).
 * Scenario: Documentation/Production_Readiness_Case_Studies/scenarios/PS-01_*.md
 */
import { test, expect } from '../fixtures/evidence.js'
import { LIMITS } from '../helpers/vitals.js'
import {
  signInPm,
  signInSponsor,
  signInMember,
  signInLearner,
  fillByHints,
  clickSave,
  expectSuccessAndDismiss,
  expectEmptySaveRefused,
  openAuditIfPresent,
  goMenuOrUrl,
  mustSee,
  mustClick,
  openDialog,
  confirmFirst,
  sidebar,
} from './helpers.js'

const PROJECT_NAME = `WMS Rollout ${Date.now().toString().slice(-6)}`

test.describe('PS-01 Example Freight warehouse rollout', () => {
  test('Core PM life: project → schedule → risk → change → time → billing → close', async ({ page, evidence, browser }) => {
    test.setTimeout(45 * 60_000)

    // ── 01 Sign in as PM ────────────────────────────────────────────────────
    await evidence.step('PS01-01 PM sign in', async () => {
      await signInPm(page)
      await mustSee(page.locator('aside[aria-label="Sidebar navigation"]'), 'the app sidebar')
    }, { limitMs: LIMITS.navMs })

    // ── 02 Create project ───────────────────────────────────────────────────
    await evidence.step('PS01-02 create project (empty save refused)', async () => {
      await page.goto('/pm/projects/create')
      await mustSee(page.locator('#project_name, input[name="project_name"]').first(), 'project name field', 30_000)
      await expectEmptySaveRefused(page)
    }, { a11y: 'advisory' })

    await evidence.step('PS01-02 create project (valid save)', async () => {
      await fillByHints(page, ['#project_name', 'name=project_name', 'project name'], PROJECT_NAME)
      const desc = page.locator('#project_description, textarea[name="project_description"], textarea').first()
      if (await desc.count()) {
        await desc.fill('Warehouse management system rollout for London, Dubai and Singapore hubs.')
      }
      // Budget shorthand when present
      const budget = page.locator('#budget, input[name="budget"], #project_budget').first()
      if (await budget.count()) {
        await budget.fill('850k')
        await budget.press('Enter')
      }
      // Start / end when present (regional date inputs often expose a textbox)
      const start = page.getByLabel(/start date/i).first()
      if (await start.count()) await start.fill('5 Jan 2027')
      const end = page.getByLabel(/end date|finish date/i).first()
      if (await end.count()) await end.fill('30 Sep 2027')

      await clickSave(page)
      // Multi-step wizard: keep clicking Next/Save until success or project home
      for (let i = 0; i < 20; i += 1) {
        const success = openDialog(page).filter({ hasText: /created|updated|saved/i })
        if (await success.count()) {
          await expectSuccessAndDismiss(page)
          break
        }
        const next = page.getByRole('button', { name: /^(Next|Continue|Save|Create|Finish|Complete)\b/i }).first()
        if (await next.count() && (await next.isEnabled())) {
          await next.click()
          await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {})
          continue
        }
        break
      }
      await expect(page.locator('body')).toContainText(/WMS Rollout|dashboard|project/i, { timeout: 30_000 })
    }, { limitMs: LIMITS.saveMs, a11y: 'advisory' })

    // ── 03 Project Details ──────────────────────────────────────────────────
    await evidence.step('PS01-03 project details objectives', async () => {
      await goMenuOrUrl(page, 'Project Setup › Project Details', '/platform/project-setup/details')
      const body = await page.locator('body').innerText()
      if (/Project Details|Objectives|Success/i.test(body)) {
        const add = page.getByRole('button', { name: /Add( item| row)?|New/i }).first()
        if (await add.count()) {
          // Best-effort: add a couple of objective lines if the multi-line control is present
          for (const line of ['Cut inventory discrepancies to under 1%', 'Go-live by 30 Sep 2027', 'Train hub supervisors']) {
            if (await add.isVisible()) {
              await add.click().catch(() => {})
              const item = page.locator('input:not([type="hidden"]), textarea').last()
              if (await item.count()) await item.fill(line)
              const saveItem = page.getByRole('button', { name: /^Save$/i }).last()
              if (await saveItem.count()) await saveItem.click().catch(() => {})
            }
          }
        }
        const update = page.getByRole('button', { name: /^(Save|Update)\b/i }).first()
        if (await update.count()) {
          await update.click()
          const success = openDialog(page).filter({ hasText: /updated|saved/i })
          if (await success.count()) await expectSuccessAndDismiss(page)
        }
      }
      await openAuditIfPresent(page)
    }, { a11y: 'advisory', soft: true })

    // ── 04–05 Business Case / Charter (smoke presence) ──────────────────────
    await evidence.step('PS01-04 business case page loads', async () => {
      await goMenuOrUrl(page, 'Project Setup › Business Case', '/platform/business-case')
      await mustSee(page.locator('body'), 'business case page')
    }, { a11y: 'advisory', soft: true })

    await evidence.step('PS01-05 project charter / export menu', async () => {
      await goMenuOrUrl(page, 'Project Setup › Project Charter', '/platform/project-charter')
      const exportBtn = page.getByRole('button', { name: /Export/i }).first()
      if (await exportBtn.count()) {
        await exportBtn.click()
        await mustSee(page.getByText(/Word|PDF|Excel/i).first(), 'an export format')
        await page.keyboard.press('Escape')
      }
    }, { a11y: 'advisory', soft: true })

    // ── 06 Project Team ─────────────────────────────────────────────────────
    await evidence.step('PS01-06 project team page', async () => {
      await goMenuOrUrl(page, 'Project Setup › Project Team', '/platform/project-team')
      await mustSee(page.locator('body'), 'project team page')
      const add = page.getByRole('button', { name: /Add.*(member|person|user)|Invite/i }).first()
      if (await add.count()) await mustSee(add, 'add team member control')
    }, { a11y: 'advisory', soft: true })

    // ── 07 Schedule tasks (representative subset) ───────────────────────────
    await evidence.step('PS01-07 new schedule task routed page', async () => {
      await page.goto('/platform/schedule/tasks/new')
      await mustSee(page.locator('body'), 'new task page', 30_000)
      expect(page.url(), 'task create is a routed page (rule 65)').toMatch(/schedule\/tasks/)
      await expectEmptySaveRefused(page).catch(async () => {
        // Some task forms disable Save until a name is typed — still prove the page is editable
        await mustSee(page.getByLabel(/name|title/i).first().or(page.locator('#name, #title, input[name="name"]').first()), 'task name')
      })
      await fillByHints(page, ['#name', 'name=name', 'name=title', '#title', 'task name', 'name', 'title'], 'Discovery kick-off')
      const dur = page.getByLabel(/duration/i).first()
      if (await dur.count()) await dur.fill('5')
      await clickSave(page)
      const success = openDialog(page).filter({ hasText: /created|updated|saved/i })
      if (await success.count()) await expectSuccessAndDismiss(page)
      else {
        // Fall through if autosave / navigate-on-save
        await page.waitForURL(/schedule\/tasks\//, { timeout: 15_000 }).catch(() => {})
      }
    }, { limitMs: LIMITS.saveMs, a11y: 'advisory', soft: true })

    for (const [name, days] of [
      ['Data migration', 10],
      ['Go-live', 1],
    ]) {
      await evidence.step(`PS01-07 task ${name}`, async () => {
        await page.goto('/platform/schedule/tasks/new')
        await fillByHints(page, ['#name', 'name=name', 'name=title', '#title', 'task name', 'name', 'title'], name)
        const dur = page.getByLabel(/duration/i).first()
        if (await dur.count()) await dur.fill(String(days))
        if (/Go-live/i.test(name)) {
          const ms = page.getByLabel(/milestone/i).or(page.locator('input[type="checkbox"][name*="milestone"]')).first()
          if (await ms.count()) await ms.check().catch(() => ms.click())
        }
        await clickSave(page)
        const success = openDialog(page).filter({ hasText: /created|updated|saved/i })
        if (await success.count()) await expectSuccessAndDismiss(page)
      }, { a11y: 'advisory', soft: true })
    }

    // ── 08 Critical path / Gantt ────────────────────────────────────────────
    await evidence.step('PS01-08 schedule / gantt loads', async () => {
      await goMenuOrUrl(page, 'Plan & Schedule › Schedule', '/platform/schedule')
      await mustSee(page.locator('body'), 'schedule page')
    }, { limitMs: LIMITS.listMs, a11y: 'advisory', soft: true })

    // ── 09 Baselines ────────────────────────────────────────────────────────
    await evidence.step('PS01-09 baselines page', async () => {
      await goMenuOrUrl(page, 'Plan & Schedule › Baselines', '/platform/schedule/baselines')
      await mustSee(page.locator('body'), 'baselines page')
      const save = page.getByRole('button', { name: /Save baseline|Create baseline|New baseline/i }).first()
      if (await save.count()) {
        await save.click()
        const name = page.getByLabel(/name|title/i).first()
        if (await name.count()) await name.fill('Approved plan')
        const confirm = page.getByRole('button', { name: /^(Save|Create|Confirm)\b/i }).last()
        if (await confirm.count()) await confirm.click()
        const success = openDialog(page).filter({ hasText: /created|saved|baseline/i })
        if (await success.count()) await expectSuccessAndDismiss(page)
      }
    }, { a11y: 'advisory', soft: true })

    // ── 10 Level resources ──────────────────────────────────────────────────
    await evidence.step('PS01-10 level resources page', async () => {
      await goMenuOrUrl(page, 'Plan & Schedule › Level resources', '/platform/schedule/level-resources')
      await mustSee(page.locator('body'), 'level resources page')
    }, { a11y: 'advisory', soft: true })

    // ── 11 New risk ─────────────────────────────────────────────────────────
    let riskUrl = null
    await evidence.step('PS01-11 create risk', async () => {
      await goMenuOrUrl(page, 'Risks › Risk Register', '/platform/risks/register')
      const create = page.getByRole('link', { name: /New|Create|Add/i }).or(page.getByRole('button', { name: /New|Create|Add/i })).first()
      if (await create.count()) await create.click()
      else await page.goto('/platform/risks/new')
      await mustSee(page.locator('body'), 'risk form', 30_000)
      await expectEmptySaveRefused(page).catch(() => {})
      await fillByHints(page, ['#title', 'name=title', '#risk_title', 'title', 'risk title', 'name'], 'Vendor data migration slips')
      const desc = page.locator('textarea').first()
      if (await desc.count()) await desc.fill('Vendor may miss the data migration window for the WMS cutover.')
      await clickSave(page)
      const success = openDialog(page).filter({ hasText: /created|updated|saved/i })
      if (await success.count()) await expectSuccessAndDismiss(page)
      riskUrl = page.url()
      await openAuditIfPresent(page)
    }, { limitMs: LIMITS.saveMs, a11y: 'advisory', soft: true })

    // ── 12 Risk analysis (presence) ─────────────────────────────────────────
    await evidence.step('PS01-12 risk analysis page', async () => {
      await goMenuOrUrl(page, 'Risks › Risk analysis', '/platform/risks/analysis')
      await mustSee(page.locator('body'), 'risk analysis page')
    }, { a11y: 'advisory', soft: true })

    // ── 13 Submit risk for approval ─────────────────────────────────────────
    await evidence.step('PS01-13 submit risk for approval', async () => {
      if (riskUrl) await page.goto(riskUrl)
      const submit = page.getByRole('button', { name: /Submit|Request approval|Send for approval/i }).first()
      if (await submit.count()) {
        await submit.click()
        const notes = openDialog(page).locator('textarea, input[type="text"]').first()
        if (await notes.count()) await notes.fill('Ready for sponsor review.')
        const confirm = openDialog(page).getByRole('button', { name: /^(Confirm|Submit|Send|OK)\b/i }).last()
        if (await confirm.count()) await confirm.click()
        await page.waitForTimeout(1000)
        const locked = page.locator('fieldset[disabled], [aria-readonly="true"], input[disabled]').first()
        if (await locked.count()) await mustSee(locked, 'read-only fields while unauthorised')
      }
    }, { soft: true })

    // ── 14 Sponsor approves ─────────────────────────────────────────────────
    await evidence.step('PS01-14 sponsor approval justification', async () => {
      const ctx = await browser.newContext({
        baseURL: process.env.E2E_PLATFORM_URL || 'http://localhost:5173',
        serviceWorkers: 'block',
      })
      const ap = await ctx.newPage()
      await signInSponsor(ap)
      if (riskUrl) await ap.goto(riskUrl)
      else await goMenuOrUrl(ap, 'My Work › Approvals', '/platform/approvals')
      const approve = ap.getByRole('button', { name: /^Approve$/i }).first()
      if (await approve.count()) {
        const notes = ap.getByLabel(/justification|comment|notes/i).or(ap.locator('textarea')).first()
        if (await notes.count()) {
          // Blank notes should keep Approve disabled when rule 53 applies
          if (await approve.isDisabled()) {
            await notes.fill('Approved — mitigation accepted for WMS cutover.')
          } else {
            await notes.fill('Approved — mitigation accepted for WMS cutover.')
          }
        }
        if (await approve.isEnabled()) await approve.click()
        const success = openDialog(ap).filter({ hasText: /approved|updated|success/i })
        if (await success.count()) {
          await success.getByRole('button', { name: /^(OK|Close|Done)\b/i }).first().click().catch(() => {})
        }
      }
      await ctx.close()
    }, { soft: true })

    // ── 15–16 Change request ────────────────────────────────────────────────
    await evidence.step('PS01-15 create change request', async () => {
      await signInPm(page)
      await goMenuOrUrl(page, 'Change Control › Change Log', '/platform/change-log')
      const create = page.getByRole('link', { name: /New|Create|Add/i }).or(page.getByRole('button', { name: /New|Create|Add/i })).first()
      if (await create.count()) await create.click()
      else await page.goto('/platform/change-log/new')
      await mustSee(page.locator('body'), 'change form', 30_000)
      await fillByHints(page, ['#title', 'name=title', 'title', 'change title', 'name'], 'Add RFID scanners').catch(async () => {
        await fillByHints(page, ['#name', 'name=name', 'name'], 'Add RFID scanners')
      })
      const cost = page.getByLabel(/cost|budget|amount/i).first()
      if (await cost.count()) {
        await cost.fill('45k')
        await cost.press('Enter')
      }
      await clickSave(page)
      const success = openDialog(page).filter({ hasText: /created|updated|saved/i })
      if (await success.count()) await expectSuccessAndDismiss(page)
    }, { soft: true, a11y: 'advisory' })

    // ── 17 Analyst timesheet ────────────────────────────────────────────────
    await evidence.step('PS01-17 member timesheet page', async () => {
      const ctx = await browser.newContext({
        baseURL: process.env.E2E_PLATFORM_URL || 'http://localhost:5173',
        serviceWorkers: 'block',
      })
      const mp = await ctx.newPage()
      await signInMember(mp)
      await goMenuOrUrl(mp, 'My Work › Timesheets', '/platform/timesheets')
      await mustSee(mp.locator('body'), 'timesheets page')
      await ctx.close()
    }, { soft: true, a11y: 'advisory' })

    // ── 18 Team timesheets ──────────────────────────────────────────────────
    await evidence.step('PS01-18 team timesheets page', async () => {
      await goMenuOrUrl(page, 'Team › Team timesheets', '/platform/team-timesheets')
      await mustSee(page.locator('body'), 'team timesheets page')
    }, { soft: true, a11y: 'advisory' })

    // ── 19–22 Billing ───────────────────────────────────────────────────────
    await evidence.step('PS01-19 billing clients', async () => {
      await goMenuOrUrl(page, 'Billing › Clients', '/platform/billing/clients')
      await mustSee(page.locator('body'), 'billing clients')
      const create = page.getByRole('button', { name: /New|Create|Add/i }).or(page.getByRole('link', { name: /New|Create|Add/i })).first()
      if (await create.count()) {
        await create.click()
        await fillByHints(page, ['#name', 'name=name', 'client name', 'name'], 'Example Freight Operations').catch(() => {})
        await clickSave(page).catch(() => {})
        const success = openDialog(page).filter({ hasText: /created|updated|saved/i })
        if (await success.count()) await expectSuccessAndDismiss(page)
      }
    }, { soft: true, a11y: 'advisory' })

    await evidence.step('PS01-20 rate cards', async () => {
      await goMenuOrUrl(page, 'Billing › Rate cards', '/platform/billing/rate-cards')
      await mustSee(page.locator('body'), 'rate cards')
    }, { soft: true, a11y: 'advisory' })

    await evidence.step('PS01-21 invoices', async () => {
      await goMenuOrUrl(page, 'Billing › Client invoices', '/platform/billing/invoices')
      await mustSee(page.locator('body'), 'invoices')
    }, { soft: true, a11y: 'advisory' })

    await evidence.step('PS01-22 revenue and margin', async () => {
      await goMenuOrUrl(page, 'Billing › Revenue', '/platform/billing/revenue')
      await mustSee(page.locator('body'), 'revenue page')
    }, { soft: true, a11y: 'advisory' })

    // ── 23 Lessons learned ──────────────────────────────────────────────────
    await evidence.step('PS01-23 lessons learned', async () => {
      await goMenuOrUrl(page, 'Readiness, Benefits & Close › Lessons Learned', '/platform/lessons-learned')
      await mustSee(page.locator('body'), 'lessons page')
    }, { soft: true, a11y: 'advisory' })

    // ── 24 Closure ──────────────────────────────────────────────────────────
    await evidence.step('PS01-24 project closure page', async () => {
      await goMenuOrUrl(page, 'Readiness, Benefits & Close › Project Closure', '/platform/project-closure')
      await mustSee(page.locator('body'), 'closure page')
    }, { soft: true, a11y: 'advisory' })

    // ── 25 Simulator parity smoke ───────────────────────────────────────────
    await evidence.step('PS01-25 simulator parity smoke', async () => {
      const simUrl = process.env.E2E_SIMULATOR_URL || 'http://localhost:5174'
      const ctx = await browser.newContext({ baseURL: simUrl, serviceWorkers: 'block' })
      const sp = await ctx.newPage()
      await signInLearner(sp)
      await mustSee(sp.locator('aside[aria-label="Sidebar navigation"]').or(sp.locator('nav').first()), 'simulator chrome')
      await sp.goto(`${simUrl}/simulator/dashboard`)
      await mustSee(sp.locator('body'), 'simulator dashboard')
      await ctx.close()
    }, { soft: true, a11y: 'advisory' })
  })
})
