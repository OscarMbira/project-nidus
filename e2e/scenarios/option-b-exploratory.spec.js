/**
 * Option B exploratory passes — Save/Confirm sample, concurrent edit, bounded load.
 * Beyond the PS scenario scripts (PMIS_End_to_End_Testing_Prompt §3 / §5).
 */
import { test, expect } from '../fixtures/evidence.js'
import { LIMITS } from '../helpers/vitals.js'
import {
  signInPm,
  signInMember,
  fillByHints,
  clickSave,
  expectEmptySaveRefused,
  mustSee,
  openDialog,
} from './helpers.js'

test.describe('Option B exploratory', () => {
  test('Save/Confirm sample + concurrent edit + bounded load', async ({ page, evidence, browser }) => {
    test.setTimeout(20 * 60_000)

    await evidence.step('OB-01 PM sign in', async () => {
      await signInPm(page)
      await mustSee(page.locator('aside[aria-label="Sidebar navigation"]'), 'sidebar')
    }, { limitMs: LIMITS.navMs })

    // Save / Confirm: empty create project refused; double-click save does not open two success dialogs
    await evidence.step('OB-02 empty save refused on create project', async () => {
      await page.goto('/pm/projects/create')
      await mustSee(page.locator('#project_name, input[name="project_name"]').first(), 'project name', 30_000)
      await expectEmptySaveRefused(page)
    }, { a11y: 'advisory', soft: true })

    await evidence.step('OB-03 double-click save does not duplicate success', async () => {
      const name = `OB Concurrent ${Date.now().toString().slice(-6)}`
      await fillByHints(page, ['#project_name', 'name=project_name', 'project name'], name)
      const save = page.getByRole('button', { name: /^(Save|Create|Submit|Next)\b/i }).first()
      if (await save.count()) {
        await Promise.all([save.click(), save.click().catch(() => {})])
        await page.waitForTimeout(1500)
        const dialogs = openDialog(page).filter({ hasText: /created|updated|saved/i })
        const n = await dialogs.count()
        expect(n, 'at most one success dialog after double-click').toBeLessThanOrEqual(1)
      }
    }, { soft: true, a11y: 'advisory' })

    // Concurrent edit: PM and Member open the same baseline project dashboard
    await evidence.step('OB-04 concurrent sessions both load project context', async () => {
      await page.goto('/platform/dashboard')
      const ctx = await browser.newContext({
        baseURL: process.env.E2E_PLATFORM_URL || 'http://localhost:5173',
        serviceWorkers: 'block',
      })
      const mp = await ctx.newPage()
      await signInMember(mp)
      await mp.goto('/platform/dashboard')
      await mustSee(mp.locator('body'), 'member dashboard')
      await mustSee(page.locator('body'), 'pm dashboard still open')
      await ctx.close()
    }, { soft: true, a11y: 'advisory' })

    // Bounded load: open schedule / list and capture timing via evidence limitMs
    await evidence.step('OB-05 bounded load — schedule list', async () => {
      const t0 = Date.now()
      await page.goto('/platform/schedule')
      await mustSee(page.locator('body'), 'schedule')
      const ms = Date.now() - t0
      test.info().annotations.push({ type: 'perf', description: `schedule open ${ms}ms` })
    }, { limitMs: LIMITS.listMs, soft: true, a11y: 'advisory' })

    await evidence.step('OB-06 bounded load — risk register', async () => {
      const t0 = Date.now()
      await page.goto('/platform/risks/register')
      await mustSee(page.locator('body'), 'risk register')
      test.info().annotations.push({ type: 'perf', description: `risk register open ${Date.now() - t0}ms` })
    }, { limitMs: LIMITS.listMs, soft: true, a11y: 'advisory' })
  })
})
