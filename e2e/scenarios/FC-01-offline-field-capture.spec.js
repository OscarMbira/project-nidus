/**
 * FC-01 — Offline site & field capture end to end (v1369). Run on its own in Chromium, Firefox and Edge:
 *   npx playwright test -c e2e/playwright.config.js --project=scenarios-chromium e2e/scenarios/FC-01
 *
 *   1. the test organisation gets early access to the module (service key, as Admin would);
 *   2. the PM keeps the baseline project offline (own session, field_capture_set_offline_project);
 *   3. the PM opens Offline & sync and presses Sync now: the project's offline copy downloads;
 *   4. the connection drops; the PM saves a new Site Diary record with a photo, and updates one of their tasks
 *      (% complete + a progress note) — both stay on the device and the badge says 3 are waiting (the photo uploads as its own item);
 *   5. the connection returns; the record, the task update and the photo (in storage) all sync;
 *   6. offline again, the PM changes the record while the office changes the same field (service key);
 *      back online the change needs attention; the PM keeps their value on the clash page; it is saved.
 * Location: Chromium and Edge grant a fixed position (London); Firefox cannot be given one by Playwright, so
 * the record is saved without a location there (the app never waits more than 15 s for it).
 * Clean-up removes everything it added.
 */
/* global Buffer, fetch, setTimeout */
import { test, expect } from '../fixtures/evidence.js'
import { LIMITS } from '../helpers/vitals.js'
import { call, config, signIn, passwordFor } from '../setup/provision-lib.mjs'
import { PERSONAS } from '../setup/personas.js'
import { signInAs, dismissOverlays, mustSee, mustClick, mustLoadPage, expectSaved, gateState } from './helpers.js'

const RUN = Date.now().toString().slice(-6)
const TITLE = `Example gate diary ${RUN}`
const REASON = 'v1369 gate FC-01'
const NO_PAGE = { a11y: false, screenshot: false }
// Steps that switch the connection off on purpose: the rest of the app's network calls fail then, as they should.
// Chromium/Edge say ERR_INTERNET_DISCONNECTED; Firefox says "CORS request did not succeed" / NS_ERROR_OFFLINE.
const OFFLINE_RE = /ERR_INTERNET_DISCONNECTED|CORS request did not succeed|Cross-Origin Request Blocked|NS_ERROR_OFFLINE|NetworkError when attempting to fetch|<unknown error>/
const OFFLINE = { a11y: 'advisory', allowConsole: [OFFLINE_RE], allowRequests: [OFFLINE_RE] }
const NOTE = `Example gate progress note ${RUN}`
// A 1×1 PNG: the phone-side shrink turns it into a JPEG before it is stored.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')

async function storageObject(cfg, path, method = 'GET') {
  const res = await fetch(`${cfg.url}/storage/v1/object/${method === 'DELETE' ? '' : 'authenticated/'}field-capture-photos${method === 'DELETE' ? '' : '/' + path}`, {
    method,
    headers: { apikey: cfg.serviceKey, Authorization: `Bearer ${cfg.serviceKey}`, 'Content-Type': 'application/json' },
    body: method === 'DELETE' ? JSON.stringify({ prefixes: [path] }) : undefined,
  })
  return res.status
}

test.describe('FC-01 Offline field capture', () => {
  test('offline copy, capture without a signal, sync, clash', async ({ page, context, evidence, browserName }) => {
    test.setTimeout(15 * 60_000)
    const cfg = config()
    const { accountId, baselineProjectId } = gateState()
    expect(accountId, 'the gate organisation (setup-provision)').toBeTruthy()
    expect(baselineProjectId, 'the gate baseline project (setup-provision)').toBeTruthy()
    if (browserName === 'chromium') {
      await context.grantPermissions(['geolocation'])
      await context.setGeolocation({ latitude: 51.5072, longitude: -0.1276, accuracy: 20 })
    }
    let recordId = null
    let photoPath = null
    let task = null

    try {
      await evidence.step('FC01-01 early access for the test organisation', async () => {
        await call(cfg, '/rest/v1/module_access_overrides?on_conflict=module_code,account_id', {
          method: 'POST',
          prefer: 'resolution=merge-duplicates,return=minimal',
          body: { module_code: 'field_capture', account_id: accountId, is_enabled: true, reason: REASON },
        })
      }, NO_PAGE)

      await evidence.step('FC01-02 PM keeps the baseline project offline (PM session)', async () => {
        // A task of the PM's on the gate project (removed afterwards).
        const pmUserId = (await call(cfg, `/rest/v1/users?email=eq.${encodeURIComponent(PERSONAS.pm.email)}&select=id`))?.[0]?.id
        const todo = (await call(cfg, '/rest/v1/task_statuses?status_code=eq.todo&is_deleted=eq.false&select=id'))?.[0]?.id
        task = (await call(cfg, '/rest/v1/tasks', {
          method: 'POST', prefer: 'return=representation',
          body: {
            task_name: `Example gate task ${RUN}`, row_version: 1, schedule_mode: 'auto', constraint_type: 'asap', is_level_pinned: false,
            project_id: baselineProjectId, assigned_to_user_id: pmUserId, status_id: todo, percentage_complete: 0,
          },
        }))?.[0] || null
        expect(task, 'the gate task').toBeTruthy()
        const pm = await signIn(cfg, PERSONAS.pm.email, passwordFor(PERSONAS.pm.email))
        await call(cfg, '/rest/v1/rpc/field_capture_set_offline_project', {
          method: 'POST', apikey: cfg.anonKey, token: pm.token,
          body: { p_project: baselineProjectId, p_on: true },
        })
      }, NO_PAGE)

      await evidence.step('FC01-03 Offline & sync downloads the project', async () => {
        await signInAs(page, 'pm')
        await dismissOverlays(page)
        await page.goto('/platform/offline-sync')
        await mustLoadPage(page, /^Offline & sync$/, 'Offline & sync')
        await mustClick(page.getByTestId('fc-sync-now'), 'Sync now')
        await mustSee(page.locator('main').getByText(/offline register\(s\)/).first(), 'the downloaded offline copy')
        // Firefox aborts the sign-in page's workspace request when this page opens (NS_BINDING_ABORTED, already ignored
        // as a request failure); the shared account code logs that abort as a console error.
      }, { a11y: 'advisory', limitMs: LIMITS.navMs, allowConsole: [/\[accountResolution\] getAccessibleWorkspaces/, /downloadable font: download failed.*fonts\.gstatic\.com/] })

      await evidence.step('FC01-04 without a signal, a new Site Diary record stays on the device', async () => {
        await context.setOffline(true)
        await mustClick(page.getByTestId('fc-open-project').first(), 'the offline project')
        await page.locator('#fc-register').selectOption({ label: 'Site Diary' })
        await mustClick(page.getByTestId('fc-new-record'), 'New Site Diary record')
        await page.locator('#fc-title').fill(TITLE)
        await page.getByRole('textbox', { name: 'Written By' }).fill('Site Manager')
        await page.getByLabel('Photos: choose photos').setInputFiles({ name: 'site.png', mimeType: 'image/png', buffer: PNG })
        await mustSee(page.getByLabel('Caption for photo 1'), 'the added photo', 30_000)
        await page.getByLabel('Caption for photo 1').fill('Example north gate')
        await mustClick(page.getByTestId('fc-save-record'), 'Save')
        await mustSee(page.getByText(/Saved on this device/).first(), 'saved on the device', 30_000)
        await mustClick(page.getByRole('button', { name: 'OK' }), 'OK')
        // The task update, still without a signal.
        await mustClick(page.getByText(task.task_name, { exact: true }).first(), 'my task')
        await page.locator('#fc-task-pct').fill(String(Math.min(100, Number(task.percentage_complete || 0) + 10)))
        await page.locator('#fc-task-note').fill(NOTE)
        await mustClick(page.getByTestId('fc-save-task'), 'Save the task update')
        await mustSee(page.getByText(/Saved on this device/).first(), 'task update saved on the device', 30_000)
        await mustClick(page.getByRole('button', { name: 'OK' }), 'OK')
        await mustSee(page.getByTestId('field-capture-badge').filter({ hasText: /Waiting to sync: 3/ }), 'the badge: 3 waiting (record, its photo, task update)')
        expect(await call(cfg, `/rest/v1/local_register_records?title=eq.${encodeURIComponent(TITLE)}&select=id`)).toHaveLength(0)
      }, OFFLINE)

      await evidence.step('FC01-05 the signal returns and the record syncs', async () => {
        await context.setOffline(false)
        await expectSaved('local_register_records', `title=eq.${encodeURIComponent(TITLE)}&select=id`, 'the synced record', 150_000)
        const row = (await call(cfg, `/rest/v1/local_register_records?title=eq.${encodeURIComponent(TITLE)}&select=id,display_id,field_values,record_project_id`))?.[0]
        recordId = row?.id
        expect(row?.record_project_id).toBe(baselineProjectId)
        expect(row?.field_values?.written_by).toBe('Site Manager')
        const photos = typeof row?.field_values?.photos === 'string' ? JSON.parse(row.field_values.photos) : row?.field_values?.photos
        photoPath = photos?.[0]?.path
        expect(photoPath, 'the photo on the record').toBeTruthy()
        expect(photos[0].caption).toBe('Example north gate')
        await expectSaved('task_progress_notes', `task_id=eq.${task.id}&note=eq.${encodeURIComponent(NOTE)}&select=id`, 'the progress note', 60_000)
        // Photos go up after records. A failed upload waits for the next sync, so press Sync now as a person would.
        let status = 0
        for (let round = 0; round < 3 && status !== 200; round += 1) {
          if (round > 0) {
            await page.goto('/platform/offline-sync')
            await mustClick(page.getByTestId('fc-sync-now'), 'Sync now')
          }
          const until = Date.now() + 75_000
          while (Date.now() < until && (status = await storageObject(cfg, photoPath)) !== 200) await new Promise((r) => setTimeout(r, 2_000))
        }
        expect(status, 'the photo is in storage').toBe(200)
        const meta = await call(cfg, `/rest/v1/field_capture_meta?record_id=eq.${recordId}&select=lat,device_label`)
        expect(meta.length, 'capture details for the Audit tab').toBeGreaterThan(0)
        if (browserName === 'chromium') expect(Number(meta[0].lat)).toBeCloseTo(51.5072, 2)
      }, NO_PAGE)

      await evidence.step('FC01-06 a clash is resolved on the clash page', async () => {
        // Refresh the offline copy so the record is in it, then edit it offline.
        await page.goto('/platform/offline-sync')
        await mustClick(page.getByTestId('fc-sync-now'), 'Sync now')
        await page.waitForTimeout(3000)
        await page.goto(`/platform/offline-sync/record/${recordId}?project=${baselineProjectId}`)
        await mustSee(page.locator('#fc-title'), 'the offline record form')
        await context.setOffline(true)
        await page.getByRole('textbox', { name: 'Written By' }).fill('Project Engineer')
        await mustClick(page.getByTestId('fc-save-record'), 'Save')
        await mustSee(page.getByText(/Saved on this device/).first(), 'saved on the device', 30_000)
        const current = (await call(cfg, `/rest/v1/local_register_records?id=eq.${recordId}&select=field_values`))?.[0]?.field_values || {}
        await call(cfg, `/rest/v1/local_register_records?id=eq.${recordId}`, {
          method: 'PATCH', prefer: 'return=minimal',
          body: { field_values: { ...current, written_by: 'Site Supervisor' }, updated_at: new Date().toISOString() },
        })
        await context.setOffline(false)
        await page.goto('/platform/offline-sync')
        await mustClick(page.getByTestId('fc-sync-now'), 'Sync now')
        await mustClick(page.locator('main').getByText('Needs attention', { exact: true }).first(), 'the Needs attention card')
        await mustClick(page.getByRole('link', { name: 'Resolve' }).first(), 'Resolve')
        await mustSee(page.getByRole('heading', { name: 'Resolve a clash' }), 'the clash page')
        await mustClick(page.getByText(/Keep yours \(this device\)/).first(), 'Keep yours')
        await mustClick(page.getByTestId('fc-resolve-clash'), 'Save my choices')
        await expectSaved('local_register_records', `id=eq.${recordId}&field_values->>written_by=eq.Project%20Engineer&select=id`, 'my value', 60_000)
      }, OFFLINE)
    } finally {
      await context.setOffline(false).catch(() => {})
      const del = (p) => call(cfg, p, { method: 'DELETE', prefer: 'return=minimal' }).catch(() => {})
      if (photoPath) await storageObject(cfg, photoPath, 'DELETE').catch(() => {})
      if (task) {
        await del(`/rest/v1/task_progress_notes?task_id=eq.${task.id}&note=eq.${encodeURIComponent(NOTE)}`)
        await del(`/rest/v1/field_capture_meta?record_id=eq.${task.id}`)
        await del(`/rest/v1/field_capture_changes?record_id=eq.${task.id}`)
        await del(`/rest/v1/tasks?id=eq.${task.id}`)
      }
      if (recordId) {
        await del(`/rest/v1/field_capture_meta?record_id=eq.${recordId}`)
        await del(`/rest/v1/field_capture_changes?record_id=eq.${recordId}`)
        await del(`/rest/v1/local_register_records?id=eq.${recordId}`)
      }
      await del(`/rest/v1/local_register_records?title=eq.${encodeURIComponent(TITLE)}`)
      await del(`/rest/v1/field_capture_offline_projects?project_id=eq.${baselineProjectId}`)
      await del(`/rest/v1/module_access_overrides?module_code=eq.field_capture&account_id=eq.${accountId}&reason=eq.${encodeURIComponent(REASON)}`)
    }
  })
})
