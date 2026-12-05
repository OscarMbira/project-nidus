/* global localStorage, navigator -- prepareWindow runs inside the page (addInitScript) */
/**
 * A second browser window (context) for another persona, prepared like the fixture's own page (v1360 S10):
 * the "install this app" prompt starts dismissed and service workers are unregistered. Without this the prompt
 * appears after 3 s over the bottom-right corner and covers Save / Create buttons (PS04-02 click timeout).
 */
export function prepareWindow() {
  try { localStorage.setItem('pwa-install-dismissed', new Date().toISOString()) } catch { /* storage blocked */ }
  if (typeof navigator !== 'undefined' && navigator.serviceWorker?.getRegistrations) {
    navigator.serviceWorker.getRegistrations().then((regs) => {
      for (const reg of regs) reg.unregister().catch(() => {})
    }).catch(() => {})
  }
}

export async function newWindow(browser, options = {}) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', ...options })
  await ctx.addInitScript(prepareWindow)
  return ctx
}
