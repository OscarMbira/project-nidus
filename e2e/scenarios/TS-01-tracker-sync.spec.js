/* global fetch, process, setTimeout */
/**
 * TS-01 — Tracker sync end to end (v1375). Run on its own in Chromium, Firefox and Edge:
 *   npx playwright test -c e2e/playwright.config.js --project=scenarios-chromium e2e/scenarios/TS-01
 *
 * Needs: Platform and Simulator served, and module.tracker_sync switched on in Admin (Module access), with
 * early-access overrides for the gate organisations (the gate cannot change admin.feature_flags). Live Jira sign-in
 * and Azure DevOps token steps need the owner's test sites and are checked by hand (guide v1375); this gate notes
 * them as skipped.
 *
 * Platform (PMO persona):
 *   1. Integrations & Security › Tracker sync adds an Azure DevOps connection (Not connected yet), then removes it.
 * Simulator (learner persona, practice tracker):
 *   2. a leaf task is added to the learner's practice project (service key); the project is created on the
 *      Simulator's create page if the learner has none;
 *   3. the learner links the project to the practice board (Link tab);
 *   4. the learner sends the task (Send tasks tab) → it is a card on the practice board at once;
 *   5. the learner moves the card to In progress, then Done → the task shows 50 % then 100 %, with actual dates;
 *   6. the task page shows "Managed in tracker" with % done read-only; the Sync log lists both directions.
 * Clean-up removes everything it added (a link that existed before is kept).
 */
import { test, expect } from '../fixtures/evidence.js'
import { LIMITS } from '../helpers/vitals.js'
import { call, config } from '../setup/provision-lib.mjs'
import { PERSONAS } from '../setup/personas.js'
import { randomUUID } from 'node:crypto'
import { newWindow } from '../helpers/window.js'
import { signInAs, dismissOverlays, mustSee, mustClick, mustLoadPage } from './helpers.js'

const RUN = Date.now().toString().slice(-6)
const TASK = `Gate tracker task ${RUN}`
const CONNECTION = `Example Boards ${RUN}`
const NO_PAGE = { a11y: false, screenshot: false }
const NAV_ABORT = [/^Error$/, /\[accountResolution\] getAccessibleWorkspaces/, /downloadable font: download failed/]
const SIM_URL = process.env.E2E_SIMULATOR_URL || 'http://localhost:5174'
const PLATFORM_URL = process.env.E2E_PLATFORM_URL || 'http://localhost:5173'
const OFF = /Tracker sync is not switched on/
const today = () => new Date().toISOString().slice(0, 10)
const inDays = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)

/** Click the success dialog's OK; if the page shows an error line instead, fail with that text. */
async function okOrError(p, what, timeout = 60_000) {
  const ok = p.getByRole('button', { name: 'OK', exact: true })
  const alert = p.getByRole('alert').filter({ hasText: /\S/ }).first()
  const end = Date.now() + timeout
  while (Date.now() < end) {
    if (await ok.isVisible().catch(() => false)) return mustClick(ok, `OK (${what})`, 5_000)
    if (await alert.isVisible().catch(() => false)) throw new Error(`${what}: the page says "${(await alert.innerText()).trim()}"`)
    await p.waitForTimeout(500)
  }
  throw new Error(`${what}: no confirmation and no error within ${timeout / 1000} s`)
}

/** Service-key REST call on the sim schema. */
async function simCall(cfg, pathname, { method = 'GET', body, prefer } = {}) {
  const res = await fetch(`${cfg.url}${pathname}`, {
    method,
    headers: {
      apikey: cfg.serviceKey, Authorization: `Bearer ${cfg.serviceKey}`,
      'Content-Type': 'application/json', Accept: 'application/json',
      'Accept-Profile': 'sim', 'Content-Profile': 'sim',
      ...(prefer ? { Prefer: prefer } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`${method} sim${pathname.split('?')[0]} → ${res.status}: ${text}`)
  return text ? JSON.parse(text) : null
}

async function simSaved(cfg, pathname, what, timeoutMs = 30_000) {
  const until = Date.now() + timeoutMs
  for (;;) {
    const rows = await simCall(cfg, pathname)
    if (rows?.length) return rows
    if (Date.now() > until) throw new Error(`${what} was not saved`)
    await new Promise((r) => setTimeout(r, 1000))
  }
}

async function served(url) {
  return fetch(url).then((r) => r.ok || r.status < 500).catch(() => false)
}

test.describe('TS-01 Tracker sync', () => {
  test('practice tracker: link, send, move, task follows; Platform connection add / remove', async ({ page, browser, evidence }) => {
    test.setTimeout(12 * 60_000)
    const cfg = config()
    if (!(await served(SIM_URL))) {
      if (process.env.E2E_GATE_MODE === 'full') throw new Error(`Simulator is not served at ${SIM_URL}`)
      test.info().annotations.push({ type: 'note', description: `Simulator not served in this smoke run (${SIM_URL}) — checked in the full gate` })
      return
    }
    test.info().annotations.push({ type: 'note', description: 'Live Jira sign-in and Azure DevOps token steps need the owner\'s test sites — checked by hand (guide v1375).' })

    const taskId = randomUUID()
    let projectId = null
    let projectCode = null
    let hadLink = false
    let taskAdded = false

    try {
      if (await served(PLATFORM_URL)) {
        const pp = page
        await evidence.step('TS01-01 PMO admin adds and removes an Azure DevOps connection', async () => {
          await signInAs(pp, 'pmo')
          await dismissOverlays(pp)
          // Let the signed-in page finish loading, so moving on does not cut its requests off (console "Failed to fetch").
          await pp.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {})
          await pp.goto('/platform/organisation/integrations/tracker-sync')
          await mustLoadPage(pp, /Tracker sync|Integrations/, 'the Tracker sync tab')
          if (await pp.getByText(OFF).count()) {
            throw new Error('Switch module.tracker_sync on in Admin (Module access) for the gate organisation before running TS-01')
          }
          await mustSee(pp.locator('#ts-c-name'), 'the add-connection form', 30_000)
          await pp.locator('#ts-c-name').fill(CONNECTION)
          await pp.locator('#ts-c-provider').selectOption('azure_devops')
          await pp.locator('#ts-c-url').fill('https://dev.azure.com/example-org')
          await mustClick(pp.getByRole('button', { name: 'Add connection' }), 'Add connection')
          await okOrError(pp, 'add connection')
          const rows = await call(cfg, `/rest/v1/tracker_connections?name=eq.${encodeURIComponent(CONNECTION)}&select=status,connection_reference`)
          expect(rows?.[0]?.status).toBe('pending')
          expect(rows?.[0]?.connection_reference, 'the display ID is assigned').toBeTruthy()
          const card = pp.locator('div', { hasText: CONNECTION }).filter({ has: pp.getByRole('button', { name: 'Remove' }) }).last()
          await mustSee(card, 'the new connection', 30_000)
          await mustClick(card.getByRole('button', { name: 'Remove' }), 'Remove')
          await mustClick(pp.getByRole('button', { name: 'Remove', exact: true }).last(), 'confirm Remove')
          await okOrError(pp, 'remove connection')
          const after = await call(cfg, `/rest/v1/tracker_connections?name=eq.${encodeURIComponent(CONNECTION)}&select=status`)
          expect(after?.[0]?.status).toBe('removed')
        }, { a11y: 'advisory', limitMs: LIMITS.navMs, allowConsole: NAV_ABORT })
      } else {
        test.info().annotations.push({ type: 'note', description: `Platform not served (${PLATFORM_URL}) — TS01-01 skipped` })
      }

      await evidence.step('TS01-02 a leaf task in the learner\'s practice project', async () => {
        const [u] = (await call(cfg, `/rest/v1/users?email=eq.${encodeURIComponent(PERSONAS.learner.email)}&select=id,auth_user_id`)) || []
        expect(u?.auth_user_id, 'the learner persona (setup-provision)').toBeTruthy()
        const lookup = async () => ((await simCall(cfg, `/rest/v1/practice_projects?user_id=in.(${u.auth_user_id},${u.id})&is_deleted=eq.false&select=id,project_code,practice_code&order=created_at.asc&limit=1`)) || [])[0]
        let pp = await lookup()
        if (!pp) {
          const c = await newWindow(browser, { baseURL: SIM_URL, serviceWorkers: 'block' })
          try {
            const p = await c.newPage()
            await signInAs(p, 'learner', { path: '/simulator/login', button: /Sign in to Simulator/i, requireSidebar: false })
            await dismissOverlays(p)
            // Let the signed-in page finish loading, so moving on does not cut its requests off (console "Failed to fetch").
            await p.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {})
            await p.goto('/simulator/practice-projects/create')
            await mustSee(p.getByRole('button', { name: 'Create Project' }), 'the practice project form', 60_000)
            await p.locator('form input[type="text"]').first().fill('TS-01 gate practice project')
            let alertText = ''
            p.on('dialog', (d) => { alertText = d.message(); d.dismiss().catch(() => {}) })
            await mustClick(p.getByRole('button', { name: 'Create Project' }), 'Create Project')
            const ok = p.getByRole('button', { name: 'OK', exact: true })
            for (let i = 0; i < 60 && !alertText && !(await ok.isVisible()); i += 1) await p.waitForTimeout(1000)
            if (alertText) throw new Error(`Creating the practice project failed: ${alertText}`)
            await mustClick(ok, 'OK', 5_000)
          } finally { await c.close() }
          for (let i = 0; i < 15 && !pp; i += 1) { pp = await lookup(); if (!pp) await new Promise((r) => setTimeout(r, 2000)) }
        }
        expect(pp, 'the learner has a practice project').toBeTruthy()
        projectId = pp.id
        projectCode = pp.project_code || pp.practice_code || pp.id
        hadLink = !!((await simCall(cfg, `/rest/v1/tracker_project_links?project_id=eq.${projectId}&select=project_id`)) || []).length
        await simCall(cfg, '/rest/v1/tasks', {
          method: 'POST', prefer: 'return=minimal',
          body: { id: taskId, practice_project_id: projectId, task_name: TASK, planned_start_date: today(), planned_end_date: inDays(5), schedule_mode: 'manual' },
        })
        taskAdded = true
      }, NO_PAGE)

      const ctx = await newWindow(browser, { baseURL: SIM_URL, serviceWorkers: 'block' })
      const sp = await ctx.newPage()
      const pagePath = (tab) => `/simulator/practice-tracker-sync?projectId=${encodeURIComponent(projectCode)}&tab=${tab}`
      try {
        await evidence.step('TS01-03 the learner links the project to the practice board', async () => {
          await signInAs(sp, 'learner', { path: '/simulator/login', button: /Sign in to Simulator/i, requireSidebar: false })
          await dismissOverlays(sp)
          // Let the signed-in page finish loading, so moving on does not cut its requests off (console "Failed to fetch").
          await sp.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {})
          await sp.goto(pagePath('link'))
          await mustLoadPage(sp, /Tracker sync/, 'the Tracker sync page')
          if (await sp.getByText(OFF).count()) throw new Error('Switch module.tracker_sync on in Admin (Module access) before running TS-01')
          if (hadLink) {
            await mustSee(sp.getByText(/Linked to/).first(), 'the existing link', 60_000)
            return
          }
          await mustSee(sp.getByRole('button', { name: 'Link project' }), 'the link form', 60_000)
          await mustClick(sp.locator('#ts-l-target'), 'the tracker project list')
          await mustClick(sp.getByRole('listbox').getByRole('option', { name: /Practice board/ }).first(), 'Practice board')
          await mustClick(sp.getByRole('button', { name: 'Link project' }), 'Link project')
          await okOrError(sp, 'link')
          await simSaved(cfg, `/rest/v1/tracker_project_links?project_id=eq.${projectId}&select=project_id`, 'the project link')
          await mustSee(sp.getByText(/Linked to/).first(), 'the link summary', 30_000)
        }, { a11y: 'advisory', limitMs: LIMITS.navMs, allowConsole: NAV_ABORT })

        await evidence.step('TS01-04 the learner sends the task; it is a card at once', async () => {
          await sp.goto(pagePath('send'))
          const box = sp.getByRole('checkbox', { name: `Choose ${TASK}` })
          await mustSee(box, 'the gate task in the send list', 60_000)
          await box.check()
          await mustClick(sp.getByRole('button', { name: 'Send 1 task' }), 'Send 1 task')
          await okOrError(sp, 'send')
          await simSaved(cfg, `/rest/v1/tracker_item_links?record_id=eq.${taskId}&state=eq.linked&select=item_key`, 'the linked item')
          await sp.goto(pagePath('board'))
          await mustSee(sp.locator('article', { hasText: TASK }), 'the card on the practice board', 30_000)
        }, { a11y: 'advisory', limitMs: LIMITS.navMs, allowConsole: NAV_ABORT })

        await evidence.step('TS01-05 moving the card updates the task', async () => {
          const card = () => sp.locator('article', { hasText: TASK })
          await mustClick(card().getByRole('button', { name: /In progress →/ }), 'move to In progress')
          await okOrError(sp, 'move')
          await simSaved(cfg, `/rest/v1/tasks?id=eq.${taskId}&percentage_complete=eq.50&actual_start_date=not.is.null&select=id`, 'the task at 50 %')
          await mustClick(card().getByRole('button', { name: /Done →/ }), 'move to Done')
          await okOrError(sp, 'move')
          await simSaved(cfg, `/rest/v1/tasks?id=eq.${taskId}&percentage_complete=eq.100&actual_end_date=not.is.null&select=id`, 'the task at 100 %')
        }, { a11y: 'advisory', limitMs: LIMITS.navMs, allowConsole: NAV_ABORT })

        await evidence.step('TS01-06 the task page shows Managed in tracker; the Sync log lists both ways', async () => {
          await sp.goto(`/simulator/practice-projects/${projectId}/schedule/tasks/${taskId}`)
          await mustSee(sp.getByText('Managed in tracker').first(), 'the tracker panel on the task page', 60_000)
          await mustClick(sp.getByRole('tab', { name: 'Progress' }), 'the Progress tab')
          await mustSee(sp.getByText(/Managed in tracker — this comes from the tracker item/).first(), 'the read-only hint on % done', 30_000)
          await sp.goto(pagePath('log'))
          await mustSee(sp.getByText('Created in the tracker').first(), 'the outgoing log row', 60_000)
          await mustSee(sp.getByText(/Progress taken from the tracker/).first(), 'the incoming log row', 30_000)
        }, { a11y: 'advisory', limitMs: LIMITS.navMs, allowConsole: NAV_ABORT })
      } finally {
        await ctx.close()
      }
    } finally {
      const del = (p) => simCall(cfg, p, { method: 'DELETE', prefer: 'return=minimal' }).catch(() => {})
      const pdel = (p) => call(cfg, p, { method: 'DELETE', prefer: 'return=minimal' }).catch(() => {})
      if (taskAdded) {
        const links = (await simCall(cfg, `/rest/v1/tracker_item_links?record_id=eq.${taskId}&select=id,item_id`).catch(() => [])) || []
        for (const l of links) {
          await del(`/rest/v1/tracker_sync_log?link_id=eq.${l.id}`)
          if (l.item_id) await del(`/rest/v1/tracker_practice_items?id=eq.${l.item_id}`)
          await del(`/rest/v1/tracker_item_links?id=eq.${l.id}`)
        }
        await del(`/rest/v1/tasks?id=eq.${taskId}`)
      }
      if (projectId && !hadLink) await del(`/rest/v1/tracker_project_links?project_id=eq.${projectId}`)
      await pdel(`/rest/v1/tracker_connections?name=eq.${encodeURIComponent(CONNECTION)}`)
    }
  })
})
