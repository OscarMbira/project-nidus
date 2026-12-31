/* global fetch, process */
/**
 * MA-01 — Approvals and updates on the move end to end (v1370). Phone-size window. Run on its own in Chromium,
 * Firefox and Edge:
 *   npx playwright test -c e2e/playwright.config.js --project=scenarios-chromium e2e/scenarios/MA-01
 *
 *   1. the test organisation gets early access to the module (service key, as Admin would);
 *   2. the PMO admin switches WhatsApp / SMS on and accepts the notice (own session); the sponsor has a confirmed
 *      number with WhatsApp consent (service key — the code itself is covered by SQL v1723 T8);
 *   3. a change request starts waiting for the sponsor (service key, raised by the PM): the sponsor is told, and the
 *      WhatsApp message carries no title;
 *   4. the sponsor opens Phone approvals on the phone, opens the item; Approve and Reject stay blocked without a
 *      justification; with one, Approve works and the change request is approved;
 *   5. the PM (requester) is told the outcome by phone notification / email only — never WhatsApp / SMS;
 *   6. the PM saves a quick status update and a quick risk (on hold);
 *   7. Simulator (when served): the learner sends a practice number code, sees it on screen, and the phone
 *      preview shows the message.
 * Clean-up removes everything it added, except the learner's practice code message in the Simulator preview.
 */
import { test, expect } from '../fixtures/evidence.js'
import { LIMITS } from '../helpers/vitals.js'
import { call, config, signIn, passwordFor } from '../setup/provision-lib.mjs'
import { PERSONAS } from '../setup/personas.js'
import { randomUUID } from 'node:crypto'
import { newWindow } from '../helpers/window.js'
import { signInAs, dismissOverlays, mustSee, mustClick, mustLoadPage, expectSaved, gateState } from './helpers.js'

const RUN = Date.now().toString().slice(-6)
const TITLE = `Example gate change ${RUN}`
const NOTE = `Example gate status ${RUN}`
const RISK = `Example gate risk ${RUN}`
const REASON = 'v1370 gate MA-01'
const PHONE = '+442079460177'
const NO_PAGE = { a11y: false, screenshot: false }
// Firefox logs a bare "Error" when moving on from the landing page cancels its background requests (seen in
// MA01-04: auth/v1/user and field_capture_config aborted by the next page.goto). A person changing page sees nothing.
const NAV_ABORT = [/^Error$/]

test.use({ viewport: { width: 390, height: 844 } })

async function servedOrNoted(url, app) {
  const up = await fetch(url).then((r) => r.ok || r.status < 500).catch(() => false)
  if (up) return true
  if (process.env.E2E_GATE_MODE === 'full') throw new Error(`${app} is not served at ${url}`)
  test.info().annotations.push({ type: 'note', description: `${app} not served in this smoke run (${url}) — checked in the full gate` })
  return false
}

const userId = async (cfg, who) =>
  (await call(cfg, `/rest/v1/users?email=eq.${encodeURIComponent(PERSONAS[who].email)}&select=id,auth_user_id`))?.[0]

test.describe('MA-01 Approvals on the move', () => {
  test('decide on the phone, alerts, outcome, quick updates, practice preview', async ({ page, browser, evidence }) => {
    test.setTimeout(12 * 60_000)
    const cfg = config()
    const { accountId, baselineProjectId } = gateState()
    expect(accountId, 'the gate organisation (setup-provision)').toBeTruthy()
    expect(baselineProjectId, 'the gate baseline project (setup-provision)').toBeTruthy()
    const crId = randomUUID()
    let sponsor = null
    let pm = null
    let hadSettings = false
    let simAccount = null

    try {
      await evidence.step('MA01-01 early access for the test organisation', async () => {
        await call(cfg, '/rest/v1/module_access_overrides?on_conflict=module_code,account_id', {
          method: 'POST',
          prefer: 'resolution=merge-duplicates,return=minimal',
          body: { module_code: 'mobile_approvals', account_id: accountId, is_enabled: true, reason: REASON },
        })
      }, NO_PAGE)

      await evidence.step('MA01-02 WhatsApp / SMS on for the organisation; the sponsor has a confirmed number', async () => {
        hadSettings = ((await call(cfg, `/rest/v1/mobile_approvals_settings?account_id=eq.${accountId}&select=id`)) || []).length > 0
        const pmo = await signIn(cfg, PERSONAS.pmo.email, passwordFor(PERSONAS.pmo.email))
        await call(cfg, '/rest/v1/rpc/mobile_approvals_settings_set', {
          method: 'POST', apikey: cfg.anonKey, token: pmo.token,
          body: { p: { messaging_enabled: true, reminder_working_days: 2, notice_accepted: true } },
        })
        sponsor = await userId(cfg, 'sponsor')
        pm = await userId(cfg, 'pm')
        expect(sponsor?.id && pm?.id, 'sponsor and PM users').toBeTruthy()
        const now = new Date().toISOString()
        await call(cfg, '/rest/v1/mobile_approvals_contacts?on_conflict=user_id', {
          method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
          body: { user_id: sponsor.id, push_on: true, email_on: true, whatsapp_on: true, sms_on: false,
                  phone_e164: PHONE, phone_verified_at: now, whatsapp_consent_at: now },
        })
        // The organisation needs allowance for the WhatsApp message (a top-up, as Admin would).
        const month = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1)).toISOString().slice(0, 10)
        await call(cfg, '/rest/v1/mobile_approvals_ledger', {
          method: 'POST', prefer: 'return=minimal',
          body: { account_id: accountId, month, kind: 'topup', delta: 5, reason: REASON },
        })
      }, NO_PAGE)

      await evidence.step('MA01-03 a change request waits for the sponsor; WhatsApp has no title', async () => {
        await call(cfg, '/rest/v1/change_requests', {
          method: 'POST', prefer: 'return=minimal',
          body: {
            id: crId, project_id: baselineProjectId, change_title: TITLE, change_description: 'Move the go-live two weeks',
            submission_date: new Date().toISOString().slice(0, 10), reason_for_change: 'Supplier late',
            proposed_solution: 'Re-plan the cutover', status: 'pending-approval', current_approver_user_id: sponsor.id,
            submitted_by: pm.id, created_by: pm.id,
          },
        })
        await expectSaved('notifications', `user_id=eq.${sponsor.id}&notification_category=eq.mobile_approvals&related_entity_id=eq.${crId}&select=id`, 'the sponsor is told', 30_000)
        const msgs = await call(cfg, `/rest/v1/mobile_approvals_messages?item_id=eq.${crId}&select=channel,kind,body,status,user_id`)
        expect(msgs.length, 'one WhatsApp message for the sponsor').toBe(1)
        expect(msgs[0].channel).toBe('whatsapp')
        expect(msgs[0].user_id).toBe(sponsor.id)
        expect(msgs[0].body, 'no title in WhatsApp / SMS (M6)').not.toContain(TITLE)
        expect(['queued', 'test', 'sent', 'delivered']).toContain(msgs[0].status)
      }, NO_PAGE)

      await evidence.step('MA01-04 the sponsor decides on the phone with a justification', async () => {
        await signInAs(page, 'sponsor', { requireSidebar: false })
        await dismissOverlays(page)
        await page.goto('/platform/phone-approvals')
        await mustLoadPage(page, /^Phone approvals$/, 'Phone approvals')
        await mustClick(page.getByText(TITLE).first(), 'the waiting change request')
        await mustSee(page.getByRole('heading', { name: TITLE }), 'the item summary')
        await mustSee(page.getByRole('link', { name: 'Open full record' }), 'Open full record')
        await expect(page.getByRole('button', { name: 'Approve', exact: true })).toBeDisabled()
        await expect(page.getByRole('button', { name: 'Reject', exact: true })).toBeDisabled()
        await page.locator('#ma-justification').fill('Within tolerance; supplier recovery plan agreed')
        await mustClick(page.getByRole('button', { name: 'Approve', exact: true }), 'Approve')
        await mustClick(page.getByRole('dialog').getByRole('button', { name: 'Approve', exact: true }), 'confirm Approve')
        await mustSee(page.getByRole('button', { name: 'OK' }), 'the success confirmation')
        await expectSaved('change_requests', `id=eq.${crId}&status=eq.approved&select=id`, 'the approved change request', 30_000)
      }, { a11y: 'advisory', limitMs: LIMITS.navMs, allowConsole: NAV_ABORT })

      await evidence.step('MA01-05 the requester is told the outcome by phone notification / email only', async () => {
        // The sponsor is done: leave the app so their idle tab stops polling (a dropped background poll here was
        // reported against MA01-07 in Firefox).
        await page.goto('about:blank')
        await expectSaved('notifications', `user_id=eq.${pm.id}&notification_category=eq.mobile_approvals&related_entity_id=eq.${crId}&select=id`, 'the requester is told', 30_000)
        const toPm = await call(cfg, `/rest/v1/mobile_approvals_messages?item_id=eq.${crId}&user_id=eq.${pm.id}&select=id`)
        expect(toPm, 'no WhatsApp / SMS for the outcome (M15)').toHaveLength(0)
      }, { ...NO_PAGE, allowConsole: NAV_ABORT })

      await evidence.step('MA01-06 the PM saves a quick status update and a quick risk', async () => {
        // The sponsor is still signed in on `page`: the PM uses their own phone window.
        const ctx = await newWindow(browser, { baseURL: process.env.E2E_PLATFORM_URL || 'http://localhost:5173', viewport: { width: 390, height: 844 } })
        const page = await ctx.newPage()
        try {
          await signInAs(page, 'pm', { requireSidebar: false })
          await dismissOverlays(page)
          await page.goto(`/platform/phone-approvals/update?projectId=${baselineProjectId}`)
          await mustLoadPage(page, /Quick update/, 'Quick update')
          await page.getByRole('radio', { name: 'Amber' }).check()
          await page.locator('#ma-note').fill(NOTE)
          await mustClick(page.getByRole('button', { name: 'Save status update' }), 'Save status update')
          await mustClick(page.getByRole('button', { name: 'OK' }), 'OK')
          await expectSaved('project_status_updates', `project_id=eq.${baselineProjectId}&note=eq.${encodeURIComponent(NOTE)}&rag=eq.amber&select=id`, 'the status update', 30_000)
          await mustClick(page.getByRole('tab', { name: 'Issue / risk' }), 'Issue / risk')
          await page.locator('#ma-kind').selectOption('risk')
          await page.locator('#ma-title').fill(RISK)
          await page.locator('#ma-desc').fill('Heavy rain forecast for the pour')
          await mustClick(page.getByRole('button', { name: 'Save on hold' }), 'Save on hold')
          await mustSee(page.getByText(/Saved on hold/).first(), 'saved on hold')
          await expectSaved('draft_queue', `entity_type=eq.risk&entity_title=eq.${encodeURIComponent(RISK)}&hold_status=eq.active&select=id`, 'the risk on hold', 30_000)
        } finally {
          await ctx.close()
        }
      }, { a11y: 'advisory', limitMs: LIMITS.navMs, allowConsole: NAV_ABORT })

      await evidence.step('MA01-07 Simulator: the practice code is on screen and in the phone preview', async () => {
        const simUrl = process.env.E2E_SIMULATOR_URL || 'http://localhost:5174'
        if (!(await servedOrNoted(simUrl, 'Simulator'))) return
        const learner = await userId(cfg, 'learner')
        simAccount = (await call(cfg, `/rest/v1/accounts?owner_user_id=eq.${learner?.id}&select=id`))?.[0]?.id || null
        if (simAccount) {
          await call(cfg, '/rest/v1/module_access_overrides?on_conflict=module_code,account_id', {
            method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
            body: { module_code: 'mobile_approvals', account_id: simAccount, is_enabled: true, reason: REASON },
          })
        }
        const ctx = await newWindow(browser, { baseURL: simUrl, serviceWorkers: 'block', viewport: { width: 390, height: 844 } })
        const sp = await ctx.newPage()
        try {
          await signInAs(sp, 'learner', { path: '/simulator/login', button: /Sign in to Simulator/i, requireSidebar: false })
          await dismissOverlays(sp)
          await sp.goto('/simulator/approval-alerts')
          await mustLoadPage(sp, /Approval alerts/, 'Approval alerts')
          await sp.locator('#ma-phone').fill('+44 20 7946 0123')
          await mustClick(sp.getByRole('button', { name: 'Send code' }), 'Send code')
          await mustSee(sp.getByText(/Practice: your code is/), 'the practice code on screen')
          await sp.goto('/simulator/phone-preview')
          await mustLoadPage(sp, /Phone preview/, 'Phone preview')
          await mustSee(sp.getByText(/Your Nidus code is/).first(), 'the code message in the preview')
        } finally {
          await ctx.close()
        }
      }, { a11y: 'advisory', allowConsole: NAV_ABORT })
    } finally {
      const del = (p) => call(cfg, p, { method: 'DELETE', prefer: 'return=minimal' }).catch(() => {})
      await del(`/rest/v1/mobile_approvals_ledger?account_id=eq.${accountId}&reason=eq.${encodeURIComponent(REASON)}`)
      await del(`/rest/v1/mobile_approvals_ledger?account_id=eq.${accountId}&message_id=not.is.null&created_at=gte.${new Date(Date.now() - 20 * 60_000).toISOString()}`)
      await del(`/rest/v1/mobile_approvals_messages?item_id=eq.${crId}`)
      await del(`/rest/v1/notifications?related_entity_id=eq.${crId}`)
      await del(`/rest/v1/background_job_markers?job_code=eq.mobile_approvals.remind&marker_key=like.*${crId}*`)
      await del(`/rest/v1/background_job_queue?dedupe_key=like.*${crId}*`)
      await del(`/rest/v1/change_requests?id=eq.${crId}`)
      await del(`/rest/v1/project_status_updates?project_id=eq.${baselineProjectId}&note=eq.${encodeURIComponent(NOTE)}`)
      await del(`/rest/v1/draft_queue?entity_type=eq.risk&entity_title=eq.${encodeURIComponent(RISK)}`)
      if (sponsor?.id) await del(`/rest/v1/mobile_approvals_contacts?user_id=eq.${sponsor.id}&phone_e164=eq.${encodeURIComponent(PHONE)}`)
      if (!hadSettings) await del(`/rest/v1/mobile_approvals_settings?account_id=eq.${accountId}`)
      await del(`/rest/v1/module_access_overrides?module_code=eq.mobile_approvals&account_id=eq.${accountId}&reason=eq.${encodeURIComponent(REASON)}`)
      if (simAccount) await del(`/rest/v1/module_access_overrides?module_code=eq.mobile_approvals&account_id=eq.${simAccount}&reason=eq.${encodeURIComponent(REASON)}`)
      // The learner's practice code message stays in their Phone preview (sim schema; the service key has no access there).
    }
  })
})
