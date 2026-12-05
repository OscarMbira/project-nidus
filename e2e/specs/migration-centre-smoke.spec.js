/**
 * v1361 — Migration Centre smoke (Platform). Requires e2e storageState + SQL applied.
 */
import { test, expect } from '@playwright/test'

test.describe('Migration Centre smoke', () => {
  test('opens checklist and risks template download UI', async ({ page }) => {
    await page.goto('/platform/migration-centre')
    await expect(page.getByRole('heading', { name: /Migration Centre/i })).toBeVisible({ timeout: 60000 })
    await expect(page.getByText(/RAID/i).first()).toBeVisible()
    const openRisks = page.getByRole('button', { name: 'Open' }).first()
    await openRisks.click()
    await expect(page.getByText(/Excel template/i)).toBeVisible()
  })
})
