/**
 * Shared form helpers for production-readiness specs.
 * @param {import('@playwright/test').Page} page
 */

/** Email / password fields — apps differ (#email vs unlabeled type=email). */
export async function fillLogin(page, email, password) {
  const emailField = page
    .locator('#email, input[name="email"], input[type="email"], input[autocomplete="email"]')
    .first()
  const passwordField = page
    .locator('#password, input[name="password"], input[type="password"], input[autocomplete="current-password"]')
    .first()
  await emailField.waitFor({ state: 'visible', timeout: 30_000 })
  await emailField.fill(email)
  await passwordField.waitFor({ state: 'visible', timeout: 15_000 })
  await passwordField.fill(password)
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
    .getByRole('button', {
      name: /^(Save Draft|Create Project|Create Risk|Update Risk|Save|Create|Update|Submit|Next)\b/i,
    })
    .or(page.locator('button[type="submit"]'))
    .first()
  await save.waitFor({ state: 'visible', timeout: 20_000 })
  await save.click()
}

/**
 * Open the risk create surface.
 * Hub `/platform/risks` may only show "Open Register →"; the register uses "Add Risk".
 * `/risks/new` is RiskDetail id="new", not a create route.
 */
export async function openRiskCreateForm(page, registerPath = '/platform/risks') {
  await page.goto(registerPath)
  await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {})
  // Dismiss SW offline shell if it appeared.
  const retry = page.getByRole('button', { name: /^Retry$/i })
  if (await retry.count()) await retry.click().catch(() => {})

  const openRegister = page.getByRole('button', { name: /Open Register/i }).or(page.getByRole('link', { name: /Open Register/i }))
  if (await openRegister.count()) {
    await openRegister.first().click()
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})
  } else if (!/risks\/register|risk-register/i.test(page.url())) {
    await page.goto('/platform/risks/register')
    await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {})
  }

  const create = page
    .getByRole('button', { name: /Create Risk|Add Risk|New Risk|^Create$|^New$|^Add$/i })
    .or(page.getByRole('link', { name: /Create Risk|Add Risk|New Risk/i }))
    .first()
  await create.waitFor({ state: 'visible', timeout: 45_000 })
  await create.click()
  // EnhancedRiskForm is a full-page surface (no wrapping <form>); title has placeholder only.
  await page
    .getByText(/^Create Risk$|^Risk Title/i)
    .or(page.getByPlaceholder(/vendor may not deliver|risk title|title/i))
    .or(page.locator('#risk_title, input[name="risk_title"]'))
    .first()
    .waitFor({ state: 'visible', timeout: 30_000 })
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
