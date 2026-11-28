/**
 * @param {import('@playwright/test').Page} page
 * @param {'light'|'dark'} target
 */
export async function setTheme(page, target) {
  const root = page.locator('html')
  const isDark = async () => root.evaluate((el) => el.classList.contains('dark'))

  const toggle = page.getByTestId('theme-toggle-button')
  await toggle.waitFor({ state: 'visible', timeout: 15_000 })

  for (let i = 0; i < 3; i += 1) {
    const dark = await isDark()
    if ((target === 'dark' && dark) || (target === 'light' && !dark)) return
    await toggle.click()
    await page.waitForTimeout(200)
  }

  const dark = await isDark()
  if ((target === 'dark' && !dark) || (target === 'light' && dark)) {
    throw new Error(`Failed to switch theme to ${target}`)
  }
}

/**
 * Spot-check: page wrapper should not use near-black full-page shells.
 * @param {import('@playwright/test').Page} page
 */
export async function assertReadableThemeSurfaces(page) {
  const bad = await page.locator('.min-h-screen.dark\\:bg-gray-950, .min-h-screen.bg-slate-950, .min-h-screen.dark\\:bg-slate-950').count()
  if (bad > 0) {
    throw new Error('Found forbidden near-black full-page shell (gray-950 / slate-950)')
  }
}
