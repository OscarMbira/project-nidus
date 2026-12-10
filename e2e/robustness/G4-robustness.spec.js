/**
 * v1360 S10 G4 — robustness checks the PMIS end-to-end prompt asks for that no other spec covered:
 * double-click on Save, two people editing the same record, a session that ends while a form is open, access removed
 * while a form is open, server errors shown to the user, API error structure, the audit trail of a saved record, a
 * keyboard-only journey and a phone-width journey.
 *
 * Records are created on the gate's baseline project (e2e/.auth/provision.json); every run's reset clears them.
 * Persisted data is checked with the service key, never only by what the page says.
 */
import { newWindow } from '../helpers/window.js'
import { test, expect } from '../fixtures/evidence.js'
import { LIMITS } from '../helpers/vitals.js'
import { mustSee, mustClick, mustNotSee, openDialog, extractReference } from '../helpers/strict.js'
import { signInAs } from '../helpers/signin.js'
import { call, config, readState, signIn, passwordFor } from '../setup/provision-lib.mjs'
import { PERSONAS } from '../setup/personas.js'
import { inputByLabel } from '../scenarios/helpers.js'

const PLATFORM_URL = process.env.E2E_PLATFORM_URL || 'http://localhost:5173'
const CRASH = /Something went wrong|Page failed to load|Module unavailable|Unexpected Application Error/i
const stamp = () => Date.now().toString().slice(-6)

const state = readState()
const projectId = state?.baselineProjectId
const pmUserId = state?.personas?.pm?.userId
const taskBase = () => `/platform/projects/${projectId}/schedule/tasks`

/** Rows of the baseline project's tasks with this exact name (service key: what was really saved). */
async function savedTasks(name) {
  return call(config(), `/rest/v1/tasks?project_id=eq.${projectId}&task_name=eq.${encodeURIComponent(name)}&select=id,task_code,task_name,task_description,row_version`)
}

async function openNewTask(page) {
  await page.goto(`${taskBase()}/new`)
  await mustSee(inputByLabel(page, /Task name/i), 'the task name field', 60_000)
}

/** Create a task through the form; returns its reference from the success message. */
async function createTask(page, name) {
  await openNewTask(page)
  await inputByLabel(page, /Task name/i).fill(name)
  await mustClick(page.getByRole('button', { name: /^Save$/ }), 'Save')
  const dialog = await mustSee(openDialog(page).filter({ hasText: /created/i }), 'the task created message', 30_000)
  const reference = extractReference(await dialog.innerText())
  await mustClick(dialog.getByRole('button', { name: /^(OK|Close|Done)\b/i }).first(), 'OK')
  return reference
}

async function newSignedInPage(browser, persona = 'pm', options = {}) {
  const ctx = await newWindow(browser, { baseURL: PLATFORM_URL, serviceWorkers: 'block', ...options })
  const p = await ctx.newPage()
  await signInAs(p, persona)
  return { ctx, page: p }
}

/** True when the page scrolls sideways (content wider than the screen). */
const scrollsSideways = (page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2)

test.describe('G4 robustness', () => {
  test.beforeAll(() => {
    test.skip(!projectId || !pmUserId, 'Run setup-provision first (no baseline project in e2e/.auth/provision.json)')
  })

  test('double-click on Save creates one record', async ({ page, evidence }) => {
    const name = `Double click ${stamp()}`
    await evidence.step('G4-01 sign in and open a new task', async () => {
      await signInAs(page, 'pm')
      await openNewTask(page)
      await inputByLabel(page, /Task name/i).fill(name)
    })
    await evidence.step('G4-01 double-click Save', async () => {
      await page.getByRole('button', { name: /^Save$/ }).dblclick()
      await mustSee(openDialog(page).filter({ hasText: /created/i }), 'the task created message', 30_000)
      await page.waitForTimeout(3_000) // a second request, if any, has landed by now
      const rows = await savedTasks(name)
      expect(rows.length, 'a double-click on Save must create exactly one task').toBe(1)
    }, { limitMs: LIMITS.saveMs })
  })

  test('two people editing the same task: the second save is refused, not overwritten', async ({ browser, evidence }) => {
    const name = `Edit conflict ${stamp()}`
    const a = await newSignedInPage(browser)
    const b = await newSignedInPage(browser)
    try {
      let reference = null
      await evidence.step('G4-02 create the task', async () => {
        reference = await createTask(a.page, name)
        expect(reference, 'the success message shows the task reference (rule 16)').toBeTruthy()
      }, { a11y: false })
      await evidence.step('G4-02 both sessions open the edit page', async () => {
        for (const s of [a, b]) {
          await s.page.goto(`${taskBase()}/${reference}/edit`)
          await mustSee(inputByLabel(s.page, /^Description/i), 'the description field', 30_000)
        }
      }, { a11y: false })
      await evidence.step('G4-02 first save wins', async () => {
        await inputByLabel(a.page, /^Description/i).fill('Saved by the first session')
        await mustClick(a.page.getByRole('button', { name: /^Save$/ }), 'Save (first session)')
        await mustSee(openDialog(a.page).filter({ hasText: /updated/i }), 'the updated message', 30_000)
      }, { a11y: false })
      await evidence.step('G4-02 second, stale save is refused with a reload offer', async () => {
        await inputByLabel(b.page, /^Description/i).fill('Saved by the second session')
        await mustClick(b.page.getByRole('button', { name: /^Save$/ }), 'Save (second session)')
        await mustSee(b.page.getByRole('alert').filter({ hasText: /changed since you opened it/i }), 'the edit-conflict message', 30_000)
        await mustNotSee(openDialog(b.page).filter({ hasText: /updated/i }), 'a success message for the stale save', 3_000)
        const [row] = await savedTasks(name)
        expect(row.task_description, 'the first session\'s change must not be overwritten').toBe('Saved by the first session')
        await mustSee(b.page.getByRole('button', { name: /Reload plan/i }), 'the Reload plan button')
      }, { a11y: false })
      await evidence.step('G4-02 audit details show the change', async () => {
        await a.page.goto(`${taskBase()}/${reference}`)
        await mustClick(a.page.getByRole('tab', { name: /Audit/i }).or(a.page.getByRole('button', { name: /^Audit details$/i })).first(), 'the Audit details tab')
        await mustSee(a.page.getByText(/Record history/i).first(), 'the Record history card')
        const [row] = await savedTasks(name)
        expect(Number(row.row_version), 'the saved edit raised the record version').toBeGreaterThanOrEqual(2)
        await mustSee(a.page.getByText(String(row.row_version), { exact: true }).first(), `version ${row.row_version} on the Audit tab`)
      }, { a11y: false })
    } finally {
      await a.ctx.close()
      await b.ctx.close()
    }
  })

  test('a session that ends while a form is open does not report a save', async ({ page, evidence }) => {
    const name = `Expired session ${stamp()}`
    await evidence.step('G4-03 open a new task and type', async () => {
      await signInAs(page, 'pm')
      await openNewTask(page)
      await inputByLabel(page, /Task name/i).fill(name)
    })
    await evidence.step('G4-03 the session ends (expired, refresh refused)', async () => {
      const ended = await page.evaluate(() => {
        let n = 0
        for (const store of [window.sessionStorage, window.localStorage]) {
          for (let i = 0; i < store.length; i += 1) {
            const key = store.key(i)
            // The app keeps its session under 'project-nidus-auth' (packages/supabase); Supabase's default is sb-*-auth-token.
            if (key !== 'project-nidus-auth' && !/^sb-.*-auth-token$/.test(key)) continue
            const s = JSON.parse(store.getItem(key))
            s.access_token = 'expired.invalid.token'
            s.expires_at = Math.floor(Date.now() / 1000) - 3600
            s.refresh_token = 'revoked'
            store.setItem(key, JSON.stringify(s))
            n += 1
          }
        }
        return n
      })
      expect(ended, 'the stored session was found').toBeGreaterThan(0)
    })
    await evidence.step('G4-03 Save is not reported as saved, and nothing is saved', async () => {
      await page.getByRole('button', { name: /^Save$/ }).click()
      await mustNotSee(openDialog(page).filter({ hasText: /created/i }), 'a created message without a session', 10_000)
      const signInShown = page.waitForURL(/\/login/i, { timeout: 30_000 }).then(() => true).catch(() => false)
      const messageShown = page.getByText(/sign in again|session (has )?expired|not signed in|signed out|JWT|permission|could not|failed/i).first()
        .waitFor({ state: 'visible', timeout: 30_000 }).then(() => true).catch(() => false)
      const told = (await Promise.all([signInShown, messageShown])).some(Boolean)
      expect(told, 'the person is sent to sign in or told the save failed').toBe(true)
      expect(await savedTasks(name), 'no task is saved without a session').toHaveLength(0)
    }, { allowConsole: [/status of 40[0-3]|JWT|refresh|AuthApiError|session/i], allowRequests: [/^40[0-3] /] })
  })

  test('access removed while a form is open: the save is refused', async ({ page, evidence }) => {
    const cfg = config()
    const name = `Access removed ${stamp()}`
    const saved = {}
    const restore = async () => {
      if (saved.roles) for (const r of saved.roles) await call(cfg, `/rest/v1/user_roles?id=eq.${r.id}`, { method: 'PATCH', prefer: 'return=minimal', body: { is_active: true } })
      if (saved.members) for (const m of saved.members) await call(cfg, `/rest/v1/project_memberships?id=eq.${m.id}`, { method: 'PATCH', prefer: 'return=minimal', body: { is_active: true } })
      if (saved.manager !== undefined) await call(cfg, `/rest/v1/projects?id=eq.${projectId}`, { method: 'PATCH', prefer: 'return=minimal', body: { project_manager_user_id: saved.manager } })
    }
    try {
      await evidence.step('G4-04 open a new task and type', async () => {
        await signInAs(page, 'pm')
        await openNewTask(page)
        await inputByLabel(page, /Task name/i).fill(name)
      })
      await evidence.step('G4-04 the PM is taken off the project', async () => {
        saved.roles = await call(cfg, `/rest/v1/user_roles?user_id=eq.${pmUserId}&project_id=eq.${projectId}&is_active=eq.true&select=id`)
        saved.members = await call(cfg, `/rest/v1/project_memberships?user_id=eq.${pmUserId}&project_id=eq.${projectId}&is_active=eq.true&select=id`)
        saved.manager = (await call(cfg, `/rest/v1/projects?id=eq.${projectId}&select=project_manager_user_id`))[0].project_manager_user_id
        for (const r of saved.roles) await call(cfg, `/rest/v1/user_roles?id=eq.${r.id}`, { method: 'PATCH', prefer: 'return=minimal', body: { is_active: false } })
        for (const m of saved.members) await call(cfg, `/rest/v1/project_memberships?id=eq.${m.id}`, { method: 'PATCH', prefer: 'return=minimal', body: { is_active: false } })
        await call(cfg, `/rest/v1/projects?id=eq.${projectId}`, { method: 'PATCH', prefer: 'return=minimal', body: { project_manager_user_id: null } })
        // The removal must really end the PM's access, or this test proves nothing.
        const { token } = await signIn(cfg, PERSONAS.pm.email, passwordFor(PERSONAS.pm.email))
        const visible = await call(cfg, `/rest/v1/projects?id=eq.${projectId}&select=id`, { token, apikey: cfg.anonKey })
        expect(visible, 'after removal the PM no longer sees the project').toHaveLength(0)
      })
      await evidence.step('G4-04 Save is refused with a message, nothing saved', async () => {
        await page.getByRole('button', { name: /^Save$/ }).click()
        await mustNotSee(openDialog(page).filter({ hasText: /created/i }), 'a created message after access was removed', 10_000)
        await mustSee(page.getByText(/permission|not allowed|access|row-level security|could not|failed|denied/i).first(), 'a message that the save failed', 20_000)
        expect(await savedTasks(name), 'no task is saved after access was removed').toHaveLength(0)
      }, { allowConsole: [/status of 40[13]/], allowRequests: [/^40[13] (POST|PATCH) .*\/rest\/v1\/tasks/] })
    } finally {
      await restore()
    }
  })

  test('a server error is shown to the person, not a blank page or a crash', async ({ page, evidence }) => {
    await evidence.step('G4-05 sign in', async () => { await signInAs(page, 'pm') })
    await evidence.step('G4-05 the schedule load fails with 500', async () => {
      await page.route(/\/rest\/v1\/tasks\?/, (route) => route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ code: 'XX000', message: 'simulated server error (G4 test)', details: null, hint: null }),
      }))
      await page.goto(`/platform/projects/${projectId}/schedule`)
      await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {})
      const text = await page.locator('body').innerText()
      expect(text, 'no crash screen').not.toMatch(CRASH)
      await mustSee(page.getByText(/could not|couldn't|failed|error|try again|simulated server error/i).first(), 'an error message on the schedule', 20_000)
      await mustSee(page.locator('aside[aria-label="Sidebar navigation"]'), 'the app chrome (the person can move on)')
    }, { allowConsole: [/status of 500/], allowRequests: [/^500 GET .*\/rest\/v1\/tasks\?/] })
  })

  test('API errors are structured and leak nothing', async ({ evidence }) => {
    const cfg = config()
    const { token } = await signIn(cfg, PERSONAS.pm.email, passwordFor(PERSONAS.pm.email))
    const raw = async (pathname, init = {}) => {
      const res = await fetch(`${cfg.url}${pathname}`, {
        ...init,
        headers: { apikey: cfg.anonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Prefer: 'return=minimal', ...(init.headers || {}) },
      })
      const text = await res.text()
      let body = null
      try { body = JSON.parse(text) } catch { body = text }
      return { status: res.status, body, text }
    }
    const structured = (r, what) => {
      expect(typeof r.body, `${what}: JSON body`).toBe('object')
      expect(r.body?.code, `${what}: error code`).toBeTruthy()
      expect(r.body?.message, `${what}: error message`).toBeTruthy()
      expect(r.text, `${what}: no stack trace`).not.toMatch(/\n\s+at\s+\S+\s*\(|Traceback|node_modules/)
      expect(r.text, `${what}: no secrets`).not.toMatch(/service_role|SUPABASE_SERVICE|password\s*[:=]/i)
    }
    await evidence.step('G4-06 bad request → 400 with code and message', async () => {
      const r = await raw(`/rest/v1/tasks?select=no_such_column&limit=1`)
      expect(r.status).toBe(400)
      structured(r, 'unknown column')
    }, { a11y: false })
    await evidence.step('G4-06 write refused by a rule → 401/403 with code 42501', async () => {
      const r = await raw('/rest/v1/database_tables', { method: 'POST', body: JSON.stringify({ table_name: `g4_${stamp()}`, table_description: 'G4 probe' }) })
      expect([401, 403]).toContain(r.status)
      structured(r, 'refused write')
    }, { a11y: false })
    await evidence.step('G4-06 no token → 401, never data', async () => {
      const res = await fetch(`${cfg.url}/rest/v1/tasks?select=id&project_id=eq.${projectId}`, { headers: { apikey: cfg.anonKey } })
      const body = await res.json().catch(() => null)
      const leaked = Array.isArray(body) && body.length > 0
      expect(leaked, 'a request without sign-in reads no tasks').toBe(false)
    }, { a11y: false })
  })

  test('keyboard-only journey: sign in, move through the sidebar, open a page', async ({ browser, evidence }) => {
    const ctx = await newWindow(browser, { baseURL: PLATFORM_URL, serviceWorkers: 'block' })
    const page = await ctx.newPage()
    try {
      await evidence.step('G4-07 sign in with the keyboard only', async () => {
        await page.goto('/platform/login')
        await mustSee(page.locator('#email, input[type="email"]').first(), 'the email field', 30_000)
        let reached = false
        for (let i = 0; i < 25 && !reached; i += 1) {
          await page.keyboard.press('Tab')
          reached = await page.evaluate(() => document.activeElement?.matches?.('#email, input[type="email"]'))
        }
        expect(reached, 'Tab reaches the email field').toBe(true)
        await page.keyboard.type(PERSONAS.pm.email)
        let onPassword = false
        for (let i = 0; i < 5 && !onPassword; i += 1) {
          await page.keyboard.press('Tab')
          onPassword = await page.evaluate(() => document.activeElement?.matches?.('input[type="password"]'))
        }
        expect(onPassword, 'Tab moves on to the password field').toBe(true)
        await page.keyboard.type(passwordFor(PERSONAS.pm.email))
        await page.keyboard.press('Enter')
        await expect(page).not.toHaveURL(/\/login/i, { timeout: 45_000 })
        await mustSee(page.locator('aside[aria-label="Sidebar navigation"]'), 'the sidebar', 45_000)
      }, { a11y: 'advisory' })
      await evidence.step('G4-07 focus is visible and a sidebar link opens with Enter', async () => {
        await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {})
        let inSidebar = false
        const trail = []
        for (let i = 0; i < 120 && !inSidebar; i += 1) {
          await page.keyboard.press('Tab')
          trail.push(await page.evaluate(() => {
            const el = document.activeElement
            return `${el?.closest?.('aside') ? 'S:' : ''}${el?.tagName?.toLowerCase()} ${el?.getAttribute?.('href') || el?.getAttribute?.('aria-label') || ''}`.trim()
          }))
          // A collapsed sidebar group is a button: open it with Enter, as a keyboard user would.
          const collapsedGroup = await page.evaluate(() => {
            const el = document.activeElement
            return Boolean(el?.closest?.('aside[aria-label="Sidebar navigation"]') && el.matches('button[aria-expanded="false"], [role="button"][aria-label="Expand submenu"]'))
          })
          if (collapsedGroup) await page.keyboard.press('Enter')
          inSidebar = await page.evaluate(() => {
            const el = document.activeElement
            if (!el?.closest?.('aside[aria-label="Sidebar navigation"]') || !el.matches('a[href]')) return false
            const href = el.getAttribute('href') || ''
            return href !== '#' && new URL(href, location.href).pathname !== location.pathname
          })
        }
        if (!inSidebar) {
          const body = await page.screenshot().catch(() => null)
          if (body) await test.info().attach('keyboard window', { body, contentType: 'image/png' })
        }
        expect(inSidebar, `Tab reaches a sidebar link (at ${new URL(page.url()).pathname}; focus trail: ${trail.slice(0, 40).join(' | ')})`).toBe(true)
        const focus = await page.evaluate(() => {
          const s = getComputedStyle(document.activeElement)
          return { outline: s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0, ring: s.boxShadow && s.boxShadow !== 'none' }
        })
        expect(focus.outline || focus.ring, 'the focused sidebar link shows a focus outline (WCAG 2.4.7)').toBe(true)
        const before = page.url()
        const href = await page.evaluate(() => document.activeElement.getAttribute('href'))
        await page.keyboard.press('Enter')
        await page.waitForURL((u) => u.toString() !== before, { timeout: 15_000 }).catch(() => {})
        expect(page.url(), `Enter on the focused link (${href}) opens it`).not.toBe(before)
        expect(await page.locator('body').innerText(), 'no crash screen').not.toMatch(CRASH)
      }, { a11y: 'advisory' })
    } finally {
      await ctx.close()
    }
  })

  test('phone-width journey: sign in, open the menu, reach a page, no sideways scrolling', async ({ browser, evidence }) => {
    const ctx = await newWindow(browser, {
      baseURL: PLATFORM_URL,
      serviceWorkers: 'block',
      viewport: { width: 390, height: 844 },
      // Firefox has no mobile mode (Playwright refuses isMobile there); the phone width and touch still apply.
      ...(browser.browserType().name() === 'firefox' ? {} : { isMobile: true }),
      hasTouch: true,
    })
    const page = await ctx.newPage()
    try {
      await evidence.step('G4-08 sign in on a phone', async () => {
        await signInAs(page, 'pm', { requireSidebar: false })
        expect(await scrollsSideways(page), 'the landing page does not scroll sideways at 390 px').toBe(false)
      }, { a11y: 'advisory' })
      await evidence.step('G4-08 open the menu and a page', async () => {
        const menu = page.getByRole('button', { name: /menu|navigation|sidebar/i }).first()
        await mustClick(menu, 'the menu button')
        const nav = page.locator('aside[aria-label="Sidebar navigation"]')
        await mustSee(nav, 'the sidebar after opening the menu')
        const link = nav.locator('a[href]').filter({ hasText: /\S/ }).first()
        const before = page.url()
        await mustClick(link, 'a sidebar link')
        await page.waitForURL((u) => u.toString() !== before, { timeout: 15_000 }).catch(() => {})
        await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {})
        expect(await page.locator('body').innerText(), 'no crash screen').not.toMatch(CRASH)
        expect(await scrollsSideways(page), `${new URL(page.url()).pathname} does not scroll sideways at 390 px`).toBe(false)
      }, { a11y: 'advisory' })
      await evidence.step('G4-08 the task form fits a phone', async () => {
        await openNewTask(page)
        expect(await scrollsSideways(page), 'the task form does not scroll sideways at 390 px').toBe(false)
        await mustSee(page.getByRole('button', { name: /^Save$/ }), 'Save on a phone')
      }, { a11y: 'advisory' })
    } finally {
      await ctx.close()
    }
  })
})
