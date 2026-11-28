/**
 * Shared form helpers for production-readiness specs.
 * @param {import('@playwright/test').Page} page
 */

export async function fillLogin(page, email, password) {
  await page.locator('#email').fill(email)
  await page.locator('#password').fill(password)
}

export async function submitPlatformLogin(page) {
  await page.getByRole('button', { name: /Sign in to Platform/i }).click()
}

export async function submitSimulatorLogin(page) {
  const btn = page.getByRole('button', { name: /Sign in/i }).first()
  await btn.click()
}

export async function expectSuccessModal(page) {
  const dialog = page.getByRole('dialog').or(page.locator('[role="dialog"]')).first()
  await dialog.waitFor({ state: 'visible', timeout: 20_000 })
  return dialog
}

export async function dismissSuccessModal(page) {
  const dialog = await expectSuccessModal(page)
  const ok = dialog.getByRole('button', { name: /^(OK|Got it|Close)$/i }).first()
  if (await ok.count()) {
    await ok.click()
  } else {
    await page.keyboard.press('Escape')
  }
}

export async function clickPrimarySave(page) {
  const save = page
    .getByRole('button', { name: /^(Save|Create|Update|Submit)$/i })
    .or(page.locator('button[type="submit"]'))
    .first()
  await save.click()
}

export async function expectValidationOrNoSuccess(page) {
  const modalVisible = await page
    .getByRole('dialog')
    .filter({ hasText: /created|updated|success/i })
    .isVisible()
    .catch(() => false)
  if (modalVisible) {
    throw new Error('Success modal appeared on empty/invalid save — validation failed to block')
  }
}

export async function openAuditTab(page) {
  const tab = page.getByRole('tab', { name: /Audit/i }).or(page.getByRole('button', { name: /Audit details/i }))
  await tab.first().click()
}

export async function clickBack(page) {
  await page.getByRole('button', { name: /^Back$/i }).or(page.getByText(/^Back$/)).first().click()
}
