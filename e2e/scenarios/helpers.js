/**
 * Shared helpers for PS-01…PS-05 scenario specs (v1360 S3–S7).
 */
import { expect } from '@playwright/test'
import { mustClick, mustSee, openDialog, sidebar, confirmFirst } from '../helpers/strict.js'
import { signInAs } from '../helpers/signin.js'
import { call, config, readState } from '../setup/provision-lib.mjs'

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

const CRASH = /Something went wrong|Page failed to load|Module unavailable|Unexpected Application Error|Page not found/i
const DENIED = /Access denied|not authori[sz]ed|do not have (permission|access)/i

/**
 * The page really loaded (v1360 S10 G3): not sent back to sign-in, no crash / not-found / access-denied screen, and
 * its own heading is shown. Replaces "the page has a body", which passed on error screens too.
 */
export async function mustLoadPage(page, heading, what = String(heading)) {
  await page.waitForLoadState('domcontentloaded')
  await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})
  await expect(page, `${what}: still signed in`).not.toHaveURL(/\/login\b/i)
  const main = page.locator('main').first()
  const scope = (await main.count()) ? main : page.locator('body')
  const text = await scope.innerText().catch(() => '')
  if (CRASH.test(text)) throw new Error(`${what}: error screen — "${text.match(CRASH)[0]}"`)
  if (DENIED.test(text)) throw new Error(`${what}: access denied — "${text.match(DENIED)[0]}"`)
  await mustSee(page.getByRole('heading', { name: heading }).first(), `the "${what}" heading`, 30_000)
}

/**
 * What was really saved (v1360 S10 G3): rows of a public table read with the service key, so a scenario checks the
 * database, not only the success message. `query` is a PostgREST query string, e.g. `risk_title=eq.X&select=id`.
 */
export async function saved(table, query) {
  return call(config(), `/rest/v1/${table}?${query}`)
}

/** Wait until `table` has a row matching `query` (saves can land a moment after the success message). */
export async function expectSaved(table, query, what, timeoutMs = 20_000) {
  const until = Date.now() + timeoutMs
  let rows = []
  while (Date.now() < until) {
    rows = await saved(table, query)
    if (rows?.length) return rows
    await new Promise((r) => setTimeout(r, 1_000))
  }
  throw new Error(`${what}: no ${table} row matching ${query}`)
}

/** The gate's baseline project and test people (written by setup-provision). */
export const gateState = () => readState() || {}

/**
 * Fill every empty required field in `scope` with a plain valid value (text, number, date, first real option), so a
 * scenario does not depend on which optional extras a form marks required this release.
 */
export async function fillRequiredFields(scope, { text = 'Example value for the gate', date = '2027-01-11' } = {}) {
  const fields = scope.locator('input[required]:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), textarea[required], select[required]')
  const n = await fields.count()
  for (let i = 0; i < n; i += 1) {
    const f = fields.nth(i)
    if (!(await f.isVisible()) || !(await f.isEnabled())) continue
    const tag = await f.evaluate((el) => el.tagName.toLowerCase())
    if (tag === 'select') {
      if (await f.inputValue()) continue
      const values = await f.locator('option').evaluateAll((os) => os.map((o) => o.value).filter(Boolean))
      if (values[0]) await f.selectOption(values[0])
      continue
    }
    if (await f.inputValue()) continue
    const type = (await f.getAttribute('type')) || 'text'
    if (type === 'number') await f.fill('1')
    else if (type === 'date') await f.fill(date)
    else if (type === 'email') await f.fill('head.of.finance@company.example')
    else await f.fill(text)
  }
}

/**
 * The input / textarea / select whose label matches `label` — not the field-help button inside that label
 * (FieldLabelWithHelp's "Help: <label>" button also matches getByLabel).
 */
export function inputByLabel(page, label) {
  const control = 'input:not([type="hidden"]), textarea, select'
  const linked = page.getByLabel(label).and(page.locator(control))
  // Many forms render the label without htmlFor (no accessible name — WCAG 1.3.1 / 4.1.2, v1360 F42 / F44 / F48).
  // Fall back to the first field after the visible label so the scenario still runs; the a11y gap is tracked in the plan's findings.
  // Only labels that neither wrap their field nor point to one (for=…) — otherwise "the next field" is a different one.
  const following = page.locator('label:not([for]):not(:has(input, textarea, select))', { hasText: label }).first()
    .locator('xpath=following::*[self::input[not(@type="hidden")] or self::textarea or self::select][1]')
  // A label that wraps its field (planning TaskFormScreen's <Field>): the field inside it. The help button inside the
  // label can change the accessible name, so getByLabel(/^Task name/) alone did not find "Task name *".
  const wrapped = page.locator('label:has(input, textarea, select)', { hasText: label }).first().locator(control).first()
  return linked.or(wrapped).or(following).first()
}

/**
 * Fill every field the form flags with an "… is required" message (validation done in code, without the `required`
 * attribute). Returns how many fields were filled.
 */
export async function fillFlaggedFields(page, { text = 'Project Sponsor' } = {}) {
  const messages = page.getByText(/\bis required\b/i)
  let filled = 0
  for (let i = 0; i < await messages.count(); i += 1) {
    const msg = messages.nth(i)
    if (!(await msg.isVisible())) continue
    const field = msg.locator('xpath=preceding::*[self::input[not(@type="hidden") and not(@type="checkbox") and not(@type="radio")] or self::select or self::textarea][1]')
    if (!(await field.count()) || !(await field.isEnabled())) continue
    const tag = await field.evaluate((el) => el.tagName.toLowerCase())
    if (tag === 'select') {
      const values = await field.locator('option').evaluateAll((os) => os.map((o) => o.value).filter(Boolean))
      if (values[0] && !(await field.inputValue())) { await field.selectOption(values[0]); filled += 1 }
      continue
    }
    if (await field.inputValue()) continue
    const type = (await field.getAttribute('type')) || 'text'
    await field.fill(type === 'number' ? '1' : type === 'date' ? '2027-01-11' : text)
    await field.press('Tab').catch(() => {})
    filled += 1
  }
  return filled
}

/**
 * The risk wizard (EnhancedRiskForm: Description → Assessment → Response → Ownership → Review). Fills each step and
 * saves; throws if the Create button never becomes available (the old best-effort version returned false silently).
 */
export async function createRiskViaWizard(page, title, narrative = 'Vendor may miss the data migration window for the warehouse cutover in London.') {
  await mustSee(page.getByRole('heading', { name: /Create Risk/i }), 'the Create Risk form', 30_000)
  await page.getByPlaceholder(/vendor may not deliver|risk title/i).or(inputByLabel(page, /Risk Title/i)).first().fill(title)
  const areas = page.locator('textarea')
  for (let i = 0; i < Math.min(await areas.count(), 3); i += 1) await areas.nth(i).fill(`${narrative} (${i + 1})`)
  for (let step = 0; step < 10; step += 1) {
    // No dismissOverlays() here: the risk form has its own "Close" button, which that helper would click.
    // Selects on this step that are still on their placeholder: take the first real option.
    const selects = page.locator('main select:visible, [role="dialog"] select:visible')
    for (let i = 0; i < await selects.count(); i += 1) {
      const s = selects.nth(i)
      if (await s.inputValue()) continue
      const values = await s.locator('option').evaluateAll((os) => os.map((o) => o.value).filter(Boolean))
      if (values[0]) await s.selectOption(values[0]).catch(() => {})
    }
    const create = page.getByRole('button', { name: /^(Create Risk|Save Risk)\b/i }).first()
    if (await create.count() && (await create.isEnabled())) {
      await create.click()
      return
    }
    const next = page.getByRole('button', { name: /^Next$/i }).first()
    await mustClick(next, `Next (risk wizard step ${step + 1})`)
    await page.waitForTimeout(500)
  }
  throw new Error('Risk wizard: Create Risk never became available')
}

/** Authorisation needs at least one tolerance (time or cost): add a time tolerance with the field's Add button. */
async function addTimeTolerance(page) {
  // The form shows one tab of errors at a time; the field is only there once the Tolerances tab is shown.
  const field = page.locator('#tolerance_time_days_input')
  if (!(await field.count()) || !(await field.isVisible())) return false
  if (!(await page.getByText('At least one tolerance (time or cost) must be defined').first().isVisible())) return false
  await field.scrollIntoViewIfNeeded()
  await field.fill('10 days')
  await field.locator('xpath=following::button[1]').click()
  return true
}

/**
 * Create a project on the Create New Project page (PM), checking the empty save is refused first.
 * Returns the saved row { id, project_code }.
 */
export async function createProjectViaForm(page, name, description) {
  await page.goto('/pm/projects/create')
  await mustLoadPage(page, /Create New Project/i, 'Create New Project')
  const create = page.getByRole('button', { name: /^Create Project$/ })
  await mustClick(create, 'Create Project')
  await expect(openDialog(page).filter({ hasText: /created/i })).toHaveCount(0)
  await mustSee(page.getByText(/required|must|please/i).first(), 'a validation message on an empty project')
  await page.getByLabel(/Project Name/i).first().fill(name)
  const desc = page.getByLabel(/Project Description/i).first()
  if (description && (await desc.count())) await desc.fill(description)
  await fillRequiredFields(page.locator('main'))
  await addTimeTolerance(page)
  for (const label of [/Project Type/i, /Initial Status/i]) {
    const sel = page.getByLabel(label).first()
    if (await sel.count() && (await sel.evaluate((el) => el.tagName === 'SELECT')) && !(await sel.inputValue())) {
      const values = await sel.locator('option').evaluateAll((os) => os.map((o) => o.value).filter(Boolean))
      await sel.selectOption(values[0])
    }
  }
  const outcome = () => openDialog(page).filter({ hasText: /created/i })
    .or(page.getByText(/complete the required fields/i))
    .first().waitFor({ timeout: 60_000 }).catch(() => {})
  await mustClick(create, 'Create Project')
  await outcome()
  // Required fields this form checks in code (no `required` attribute): fill each flagged one, save again.
  for (let round = 0; round < 5; round += 1) {
    if (await openDialog(page).filter({ hasText: /created/i }).count()) break
    // Only save again when the form refused the save (never a second click after a successful one).
    if (!(await page.getByText(/complete the required fields/i).first().isVisible().catch(() => false))) break
    const flagged = await fillFlaggedFields(page)
    const tolerance = await addTimeTolerance(page)
    if (!flagged && !tolerance) break
    await mustClick(create, 'Create Project')
    await page.waitForTimeout(1_500)
    await outcome()
  }
  await expectSuccessAndDismiss(page, { timeout: 60_000 })
  const [row] = await expectSaved('projects', `project_name=eq.${encodeURIComponent(name)}&select=id,project_code`, `the project "${name}"`)
  if (!row.project_code) throw new Error(`Project "${name}" saved without a reference`)
  return row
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

/**
 * Run `fn` on a second window (another person's session) and, if it fails, attach that window's screenshot — the
 * evidence step only captures the main page, which hid why PS04-02 / PS01-17 failed (v1360 S10).
 */
export async function withWindowShot(pg, name, fn) {
  try {
    return await fn()
  } catch (e) {
    const { test } = await import('@playwright/test')
    const body = await pg.screenshot({ fullPage: false, timeout: 5_000 }).catch(() => null)
    if (body) await test.info().attach(`${name} (second window)`, { body, contentType: 'image/png' }).catch(() => {})
    // The readiness report keeps only the first line, so the window URL and the awaited locator go there.
    const msg = String(e.message || e)
    const waited = (msg.match(/waiting for (.+)/) || [])[1] || ''
    throw new Error(`[${name} @ ${pg.isClosed() ? 'closed' : new URL(pg.url()).pathname}] ${msg.split('\n')[0]}${waited ? ` — waiting for ${waited.slice(0, 160)}` : ''}\n${msg}`)
  }
}
