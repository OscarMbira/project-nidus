/**
 * Strict browser-test helpers (v1360 S0, gap G2).
 *
 * Gate specs never branch on "if the button exists": every expected element is asserted with these helpers, so a
 * missing button, message or page FAILS the run instead of passing silently.
 */
import { expect } from '@playwright/test'

// ── Pure helpers (unit tested in e2e/__tests__) ──────────────────────────────

/** 'Plan & Schedule › Risks' → ['Plan & Schedule', 'Risks'] (› or > as separator). */
export function parseMenuPath(menuPath) {
  const parts = String(menuPath || '')
    .split(/\s*[›>]\s*/)
    .map((p) => p.trim())
    .filter(Boolean)
  if (!parts.length) throw new Error(`Empty sidebar path: "${menuPath}"`)
  return parts
}

export const escapeRegExp = (text) => String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Exact (whole-text, case-sensitive) label match, ignoring surrounding white space. */
export const exactText = (label) => new RegExp(`^\\s*${escapeRegExp(label)}\\s*$`)

/**
 * The record reference shown in a success message, e.g. "RSK-0007" or "PRJ-2026-0012".
 * Returns null when there is none (the success-message rule requires one — rule 16).
 */
export function extractReference(text) {
  const m = String(text || '').match(/\b[A-Z][A-Z0-9]{1,9}(?:-[A-Z0-9]{1,10})*-\d{1,8}\b/)
  return m ? m[0] : null
}

/**
 * Validate and fill defaults for a formChecks spec. Throws on a malformed spec so a typo fails loudly.
 *
 * spec = {
 *   name: 'Risk',                                      // for messages / screenshots
 *   fields: [{ label, value, required?, fill?(page, value), invalid?: [{ value, message }] }],
 *   save?: RegExp,                                     // save button name (default Save|Create|Submit|Update)
 *   success?: RegExp,                                  // success message text (default created|updated|saved)
 *   requireReference?: boolean,                        // success must show a record reference (default true)
 *   reload?: boolean,                                  // reload and check the values are shown (default true)
 *   audit?: boolean,                                   // open the Audit details tab (default true, rule 63.1)
 *   unsavedGuard?: boolean,                            // cancel with changes asks first (default true, rule 52)
 *   cancel?: RegExp,                                   // cancel / back control (default Cancel|Back)
 * }
 */
export function normaliseFormSpec(spec) {
  if (!spec || typeof spec !== 'object') throw new Error('formChecks: spec is required')
  if (!spec.name) throw new Error('formChecks: spec.name is required')
  if (!Array.isArray(spec.fields) || spec.fields.length === 0) throw new Error(`formChecks(${spec.name}): fields are required`)
  const fields = spec.fields.map((f, i) => {
    if (!f || !f.label) throw new Error(`formChecks(${spec.name}): field ${i + 1} has no label`)
    if (f.value === undefined) throw new Error(`formChecks(${spec.name}): field "${f.label}" has no value`)
    for (const bad of f.invalid || []) {
      if (bad.value === undefined || !bad.message) {
        throw new Error(`formChecks(${spec.name}): invalid case for "${f.label}" needs value and message`)
      }
    }
    return { required: false, invalid: [], ...f }
  })
  return {
    save: /^(Save|Create|Submit|Update)\b/i,
    success: /created|updated|saved/i,
    requireReference: true,
    reload: true,
    audit: true,
    unsavedGuard: true,
    cancel: /^(Cancel|Back)\b/i,
    ...spec,
    fields,
  }
}

// ── Browser helpers ──────────────────────────────────────────────────────────

/** The element must become visible. `what` names it in the failure message. */
export async function mustSee(locator, what, timeout = 15_000) {
  await expect(locator, `Expected to see ${what}`).toBeVisible({ timeout })
  return locator
}

/** The element must be visible and enabled, then it is clicked. */
export async function mustClick(locator, what, timeout = 15_000) {
  await mustSee(locator, what, timeout)
  await expect(locator, `Expected ${what} to be enabled`).toBeEnabled({ timeout })
  await locator.click()
  return locator
}

/** The element must NOT be visible (e.g. no success message after an invalid save). */
export async function mustNotSee(locator, what, timeout = 2_000) {
  await expect(locator, `Did not expect to see ${what}`).toBeHidden({ timeout })
}

/** The open dialog (confirmation, success message). */
export const openDialog = (page) => page.getByRole('dialog').last()

/**
 * Run an action that must ask for confirmation first; then confirm it.
 * `notes` fills the dialog's required notes / reason box (e.g. approvals — rule 53).
 */
export async function confirmFirst(page, action, { confirm = /^(Confirm|Yes|OK|Continue|Delete|Activate|Approve|Reject|Archive|Discard)\b/i, notes } = {}) {
  await action()
  const dialog = await mustSee(openDialog(page), 'a confirmation dialog')
  if (notes !== undefined) {
    const box = dialog.locator('textarea, input[type="text"]').first()
    await mustSee(box, 'the notes box in the confirmation dialog')
    const button = dialog.getByRole('button', { name: confirm }).last()
    await expect(button, 'Confirm must stay disabled until notes are given').toBeDisabled()
    await box.fill(notes)
  }
  await mustClick(dialog.getByRole('button', { name: confirm }).last(), 'the confirm button')
}

/** A sidebar row (link or section button) whose visible label is exactly `label`. */
export function sidebarItem(page, label) {
  const nav = page.locator('aside[aria-label="Sidebar navigation"]')
  return nav
    .locator('a, button')
    .filter({ has: page.locator('span', { hasText: exactText(label) }) })
    .first()
}

/** Navigate like a user: open each section in the sidebar, then click the page. */
export const sidebar = {
  async go(page, menuPath) {
    const parts = parseMenuPath(menuPath)
    for (let i = 0; i < parts.length; i += 1) {
      const item = sidebarItem(page, parts[i])
      await mustSee(item, `sidebar item "${parts.slice(0, i + 1).join(' › ')}"`)
      const last = i === parts.length - 1
      if (!last) {
        const next = sidebarItem(page, parts[i + 1])
        if (!(await next.isVisible())) await item.click()
        continue
      }
      const before = page.url()
      await item.click()
      await page.waitForURL((url) => url.toString() !== before, { timeout: 15_000 }).catch(() => {
        throw new Error(`Sidebar "${menuPath}" did not change the page (still ${before})`)
      })
      await page.waitForLoadState('domcontentloaded')
    }
  },
}

async function fillField(page, field, value) {
  if (field.fill) return field.fill(page, value)
  const input = page.getByLabel(field.label, { exact: true }).first()
  await mustSee(input, `field "${field.label}"`)
  const tag = await input.evaluate((el) => el.tagName.toLowerCase())
  if (tag === 'select') {
    await input.selectOption({ label: String(value) })
  } else {
    await input.fill(String(value))
    // Amount shorthand (rule 36) and some inputs convert on Enter / blur.
    await input.blur()
  }
}

/**
 * The standard form check (G2): empty save is refused with messages, invalid values are refused, cancelling with
 * changes asks first, a valid save shows the success message with the record's reference, the values survive a
 * reload, and the Audit details tab is there. The page must already show the empty create form.
 * Returns { reference }.
 */
export async function formChecks(page, rawSpec, evidence = null) {
  const spec = normaliseFormSpec(rawSpec)
  const step = (name, fn) => (evidence ? evidence.step(`${spec.name}: ${name}`, fn) : fn())
  const saveButton = () => page.getByRole('button', { name: spec.save }).first()
  const success = () => openDialog(page).filter({ hasText: spec.success })

  if (spec.fields.some((f) => f.required)) {
    await step('empty save is refused', async () => {
      await mustClick(saveButton(), 'the save button')
      await mustNotSee(success(), 'a success message after an empty save')
      await mustSee(page.getByText(/required/i).first(), 'a "required" message')
    })
  }

  for (const field of spec.fields) {
    for (const bad of field.invalid) {
      await step(`"${field.label}" refuses ${JSON.stringify(bad.value)}`, async () => {
        await fillField(page, field, bad.value)
        await mustClick(saveButton(), 'the save button')
        await mustNotSee(success(), `a success message with an invalid "${field.label}"`)
        await mustSee(page.getByText(bad.message).first(), `the message ${bad.message}`)
      })
    }
  }

  await step('fill valid values', async () => {
    for (const field of spec.fields) await fillField(page, field, field.value)
  })

  if (spec.unsavedGuard) {
    await step('cancel with changes asks first', async () => {
      await mustClick(page.getByRole('button', { name: spec.cancel }).first(), 'the cancel / back button')
      const dialog = await mustSee(openDialog(page), 'the unsaved-changes question')
      await mustClick(dialog.getByRole('button', { name: /^(Stay|Keep editing|Cancel|No)\b/i }).first(), 'stay on the form')
      await mustNotSee(openDialog(page), 'the unsaved-changes question after choosing to stay')
    })
  }

  let reference = null
  await step('valid save shows the success message', async () => {
    await mustClick(saveButton(), 'the save button')
    const dialog = await mustSee(success(), `the ${spec.name} success message`, 20_000)
    const text = await dialog.innerText()
    reference = extractReference(text)
    if (spec.requireReference && !reference) throw new Error(`Success message has no record reference: "${text.trim()}"`)
    await mustClick(dialog.getByRole('button', { name: /^(OK|Close|Done|Got it)\b/i }).first(), 'OK on the success message')
  })

  if (spec.reload) {
    await step('values are shown after reload', async () => {
      await page.reload()
      for (const field of spec.fields) {
        const shown = page.getByText(String(field.shownAs ?? field.value), { exact: false }).first()
        const input = page.locator(`input[value="${String(field.shownAs ?? field.value).replace(/"/g, '\\"')}"]`).first()
        await expect(shown.or(input), `"${field.label}" should show ${field.shownAs ?? field.value} after reload`).toBeVisible()
      }
    })
  }

  if (spec.audit) {
    await step('Audit details tab', async () => {
      await mustClick(page.getByRole('tab', { name: /Audit/i }).or(page.getByRole('button', { name: /^Audit details$/i })).first(), 'the Audit details tab')
      await mustSee(page.getByText(/Record history/i).first(), 'the Record history card')
    })
  }

  return { reference }
}
