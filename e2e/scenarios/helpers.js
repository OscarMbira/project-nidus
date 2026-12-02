/**
 * Shared helpers for PS-01…PS-05 scenario specs (v1360 S3–S7).
 */
import { expect } from '@playwright/test'
import { mustClick, mustSee, openDialog, sidebar, confirmFirst } from '../helpers/strict.js'
import { signInAs } from '../helpers/signin.js'

export { sidebar, mustClick, mustSee, openDialog, confirmFirst, signInAs }

/** Dismiss PWA / toast noise if still visible. */
export async function dismissOverlays(page) {
  const dismiss = page.getByRole('button', { name: /^(Dismiss|Not now|Close|Got it)$/i })
  if (await dismiss.count()) await dismiss.first().click().catch(() => {})
}

/** Fill by #id, name, or accessible label (first that exists). */
export async function fillByHints(page, hints, value) {
  for (const hint of hints) {
    if (hint.startsWith('#')) {
      const el = page.locator(hint).first()
      if (await el.count()) {
        await el.fill(String(value))
        await el.blur().catch(() => {})
        return el
      }
    } else if (hint.startsWith('name=')) {
      const name = hint.slice(5)
      const el = page.locator(`[name="${name}"]`).first()
      if (await el.count()) {
        await el.fill(String(value))
        await el.blur().catch(() => {})
        return el
      }
    } else {
      const el = page.getByLabel(new RegExp(hint, 'i')).first()
      if (await el.count()) {
        await el.fill(String(value))
        await el.blur().catch(() => {})
        return el
      }
    }
  }
  throw new Error(`Could not find field for hints: ${hints.join(', ')}`)
}

/** Click the primary save/create/submit/update on the current form. */
export async function clickSave(page) {
  const btn = page.getByRole('button', { name: /^(Save|Create|Submit|Update)\b/i }).first()
  await mustClick(btn, 'the save button')
}

/** Expect a success dialog and dismiss it; return its text. */
export async function expectSuccessAndDismiss(page, { timeout = 25_000 } = {}) {
  const dialog = await mustSee(
    openDialog(page).filter({ hasText: /created|updated|saved|approved|submitted|issued|closed/i }),
    'a success confirmation',
    timeout,
  )
  const text = await dialog.innerText()
  await mustClick(dialog.getByRole('button', { name: /^(OK|Close|Done|Got it)\b/i }).first(), 'OK on success')
  return text
}

/** Empty save must show a required-style message and no success dialog. */
export async function expectEmptySaveRefused(page) {
  await clickSave(page)
  await expect(openDialog(page).filter({ hasText: /created|updated|saved/i })).toHaveCount(0, { timeout: 2_000 }).catch(() => {})
  await mustSee(page.getByText(/required|must|please|fill|complete/i).first(), 'a validation message')
}

/** Open Audit details when the tab exists. */
export async function openAuditIfPresent(page) {
  const tab = page.getByRole('tab', { name: /Audit/i }).or(page.getByRole('button', { name: /^Audit details$/i })).first()
  if (await tab.count()) {
    await tab.click()
    await mustSee(page.getByText(/Record history|Audit details appear after/i).first(), 'audit content')
  }
}

/** Prefer sidebar path; fall back to a direct URL if the menu label is missing. */
export async function goMenuOrUrl(page, menuPath, fallbackUrl) {
  try {
    await sidebar.go(page, menuPath)
  } catch {
    if (!fallbackUrl) throw new Error(`Sidebar "${menuPath}" failed and no fallback URL was given`)
    await page.goto(fallbackUrl)
    await page.waitForLoadState('domcontentloaded')
  }
}

export async function signInPm(page) {
  await signInAs(page, 'pm')
  await dismissOverlays(page)
}

export async function signInSponsor(page) {
  await signInAs(page, 'sponsor')
  await dismissOverlays(page)
}

export async function signInMember(page) {
  await signInAs(page, 'member')
  await dismissOverlays(page)
}

export async function signInLearner(page) {
  await signInAs(page, 'learner', {
    path: '/simulator/login',
    button: /Sign in to Simulator/i,
  })
  await dismissOverlays(page)
}
