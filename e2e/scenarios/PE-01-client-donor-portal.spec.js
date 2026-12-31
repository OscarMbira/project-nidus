/* global fetch, process, Buffer */
/**
 * PE-01 — Client and donor portal with evidence end to end (v1371). Run on its own in Chromium, Firefox and Edge:
 *   npx playwright test -c e2e/playwright.config.js --project=scenarios-chromium e2e/scenarios/PE-01
 *
 *   1. the test organisation gets early access to the module; a portal and an achieved milestone are set up on the
 *      baseline project (service key, as the PM's earlier work would);
 *   2. the PM adds evidence with an uploaded file and publishes it;
 *   3. the PM invites a guest (no staff warning) and sends the milestone for sign-off;
 *   4. the guest opens the personal link (no Nidus sign-in), asks for a code, signs in with it, sees the milestone and
 *      its evidence; Accept stays blocked without a comment; with one, Accept works;
 *   5. the sign-off is accepted, the milestone shows the decision and the activity is recorded;
 *   6. Simulator (when served): the learner opens Client Portal.
 * The emailed link and code are replaced with known values through the service key (same hash as SQL v1725), as
 * SQL v1730 does. Clean-up removes everything it added.
 */
import { test, expect } from '../fixtures/evidence.js'
import { LIMITS } from '../helpers/vitals.js'
import { call, config } from '../setup/provision-lib.mjs'
import { PERSONAS } from '../setup/personas.js'
import { randomUUID, createHash } from 'node:crypto'
import { newWindow } from '../helpers/window.js'
import { signInAs, dismissOverlays, mustSee, mustClick, mustLoadPage, expectSaved, gateState } from './helpers.js'

const RUN = Date.now().toString().slice(-6)
const SLUG = `pe01-gate-${RUN}`
const PORTAL = `Example gate portal ${RUN}`
const MILESTONE = `Example gate handover ${RUN}`
const EVIDENCE = `Example gate site photos ${RUN}`
const GUEST_EMAIL = `head.of.finance.${RUN}@company.example`
const COMMENT = 'Handover checked against the photos; accepted.'
const REASON = 'v1371 gate PE-01'
const TOKEN = createHash('sha256').update(`pe01-${RUN}-${randomUUID()}`).digest('hex')
const CODE = '123456'
const NO_PAGE = { a11y: false, screenshot: false }
// A fetch cut off when the page changes (Firefox logs the workspace lookup during sign-in; also allowed in FC-01).
const NAV_ABORT = [/^Error$/, /\[accountResolution\] getAccessibleWorkspaces/]
const sha = (text) => createHash('sha256').update(text, 'utf8').digest('hex')

async function servedOrNoted(url, app) {
  const up = await fetch(url).then((r) => r.ok || r.status < 500).catch(() => false)
  if (up) return true
  if (process.env.E2E_GATE_MODE === 'full') throw new Error(`${app} is not served at ${url}`)
  test.info().annotations.push({ type: 'note', description: `${app} not served in this smoke run (${url}) — checked in the full gate` })
  return false
}

const userRow = async (cfg, who) =>
  (await call(cfg, `/rest/v1/users?email=eq.${encodeURIComponent(PERSONAS[who].email)}&select=id,auth_user_id`))?.[0]

test.describe('PE-01 Client and donor portal', () => {
  test('evidence, guest invite, code sign-in, milestone sign-off, practice portal', async ({ page, browser, evidence }) => {
    test.setTimeout(12 * 60_000)
    const cfg = config()
    const { accountId, baselineProjectId } = gateState()
    expect(accountId, 'the gate organisation (setup-provision)').toBeTruthy()
    expect(baselineProjectId, 'the gate baseline project (setup-provision)').toBeTruthy()
    const portalId = randomUUID()
    const milestoneId = randomUUID()
    let itemId = null
    let guestId = null
    let simAccount = null
    const base = `/pm/settings/client-portal/${SLUG}`

    try {
      await evidence.step('PE01-01 early access; a portal and an achieved milestone on the baseline project', async () => {
        await call(cfg, '/rest/v1/module_access_overrides?on_conflict=module_code,account_id', {
          method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
          body: { module_code: 'portal_evidence', account_id: accountId, is_enabled: true, reason: REASON },
        })
        const pm = await userRow(cfg, 'pm')
        expect(pm?.auth_user_id, 'the PM user').toBeTruthy()
        await call(cfg, '/rest/v1/client_portal_configs', {
          method: 'POST', prefer: 'return=minimal',
          body: { id: portalId, project_id: baselineProjectId, portal_name: PORTAL, portal_slug: SLUG, audience: 'client', created_by: pm.auth_user_id },
        })
        await call(cfg, '/rest/v1/client_portal_sections', {
          method: 'POST', prefer: 'return=minimal',
          body: [
            { portal_id: portalId, section_key: 'overview', section_label: 'Overview', is_visible: true, sort_order: 1 },
            { portal_id: portalId, section_key: 'milestones', section_label: 'Milestones', is_visible: true, sort_order: 2 },
            { portal_id: portalId, section_key: 'evidence', section_label: 'Evidence', is_visible: true, sort_order: 3 },
          ],
        })
        const today = new Date().toISOString().slice(0, 10)
        await call(cfg, '/rest/v1/milestones', {
          method: 'POST', prefer: 'return=minimal',
          body: { id: milestoneId, project_id: baselineProjectId, milestone_name: MILESTONE, target_date: today, actual_date: today, status: 'achieved', sequence_order: 9101 },
        })
      }, NO_PAGE)

      await evidence.step('PE01-02 the PM adds evidence with a file and publishes it', async () => {
        await signInAs(page, 'pm')
        await dismissOverlays(page)
        await page.goto(`${base}?projectId=${baselineProjectId}`)
        await mustLoadPage(page, new RegExp(PORTAL), 'the portal page')
        await mustClick(page.getByRole('tab', { name: 'Evidence' }), 'Evidence tab')
        await mustClick(page.getByRole('button', { name: 'Add evidence' }), 'Add evidence')
        await mustLoadPage(page, /Add evidence/, 'the evidence page')
        await page.locator('#pe-ev-title').fill(EVIDENCE)
        await page.locator('#pe-ev-upload').setInputFiles({ name: 'site-photo.png', mimeType: 'image/png', buffer: Buffer.from('89504e470d0a1a0a', 'hex') })
        await mustClick(page.getByRole('button', { name: 'Save', exact: true }), 'Save')
        await mustSee(page.getByRole('button', { name: 'OK', exact: true }), 'the success confirmation', 60_000)
        const saved = await expectSaved('portal_evidence_items', `portal_id=eq.${portalId}&title=eq.${encodeURIComponent(EVIDENCE)}&status=eq.draft&select=id`, 'the evidence draft', 30_000)
        itemId = saved?.[0]?.id || (await call(cfg, `/rest/v1/portal_evidence_items?portal_id=eq.${portalId}&select=id`))?.[0]?.id
        expect(itemId, 'the evidence item').toBeTruthy()
        const files = await call(cfg, `/rest/v1/portal_evidence_files?item_id=eq.${itemId}&select=storage_path`)
        expect(files?.[0]?.storage_path || '', 'the file is stored under the project').toContain(`platform/${baselineProjectId}/${itemId}/`)
        // The milestone list on a long-lived project can be long; the link to the milestone is set directly.
        await call(cfg, `/rest/v1/portal_evidence_items?id=eq.${itemId}`, { method: 'PATCH', prefer: 'return=minimal', body: { milestone_id: milestoneId } })
        // OK opens the evidence page fresh, so it shows the milestone link set above (no reload).
        await mustClick(page.getByRole('button', { name: 'OK', exact: true }), 'OK', 60_000)
        await mustClick(page.getByRole('button', { name: 'Publish', exact: true }), 'Publish', 60_000)
        await mustClick(page.getByRole('button', { name: 'OK', exact: true }), 'OK', 60_000)
        await expectSaved('portal_evidence_items', `id=eq.${itemId}&status=eq.published&select=id`, 'the published evidence', 30_000)
      }, { a11y: 'advisory', limitMs: LIMITS.navMs, allowConsole: NAV_ABORT })

      await evidence.step('PE01-03 the PM invites a guest and sends the milestone for sign-off', async () => {
        await page.goto(`${base}/guests?projectId=${baselineProjectId}`)
        await mustLoadPage(page, /Guests/, 'the guests page')
        await page.locator('#pe-guest-email').fill(GUEST_EMAIL)
        await page.locator('#pe-guest-name').fill('Head of Finance')
        await mustClick(page.getByRole('button', { name: 'Send invitation' }), 'Send invitation')
        await mustClick(page.getByRole('button', { name: 'OK', exact: true }), 'OK', 60_000)
        const g = await expectSaved('client_portal_guests', `portal_id=eq.${portalId}&guest_email=eq.${encodeURIComponent(GUEST_EMAIL)}&select=id`, 'the guest', 30_000)
        guestId = g?.[0]?.id || (await call(cfg, `/rest/v1/client_portal_guests?portal_id=eq.${portalId}&select=id`))?.[0]?.id
        expect(guestId, 'the guest row').toBeTruthy()
        await expectSaved('background_job_queue', `job_code=eq.portal.email&dedupe_key=eq.portal-invite:${guestId}&select=id`, 'the invitation email is queued', 30_000)

        await page.goto(`${base}?projectId=${baselineProjectId}`)
        await mustLoadPage(page, new RegExp(PORTAL), 'the portal page')
        await mustClick(page.getByRole('tab', { name: 'Sign-off' }), 'Sign-off tab')
        await mustClick(page.getByRole('row', { name: new RegExp(MILESTONE) }).getByRole('button', { name: 'Send for sign-off' }), 'Send for sign-off')
        await mustClick(page.getByRole('dialog').getByRole('button', { name: 'Send', exact: true }), 'confirm Send')
        await mustClick(page.getByRole('button', { name: 'OK', exact: true }), 'OK', 60_000)
        await expectSaved('portal_signoffs', `portal_id=eq.${portalId}&milestone_id=eq.${milestoneId}&status=eq.waiting&select=id`, 'the waiting sign-off', 30_000)
      }, { a11y: 'advisory', limitMs: LIMITS.navMs, allowConsole: NAV_ABORT })

      await evidence.step('PE01-04 the guest signs in with a code and accepts with a comment', async () => {
        // The real link and code are only emailed: set known ones (same hash as public.pe_hash).
        await call(cfg, `/rest/v1/client_portal_guests?id=eq.${guestId}`, { method: 'PATCH', prefer: 'return=minimal', body: { access_token_hash: sha(TOKEN) } })
        const ctx = await newWindow(browser, { baseURL: process.env.E2E_PLATFORM_URL || 'http://localhost:5173', viewport: { width: 390, height: 844 } })
        const gp = await ctx.newPage()
        try {
          await gp.goto(`/portal/${SLUG}?t=${TOKEN}`)
          await mustSee(gp.getByText(PORTAL).first(), 'the portal name on the sign-in page')
          await mustSee(gp.getByText('Powered by Nidus'), 'the footer')
          await expect(gp, 'the personal link leaves the address bar').not.toHaveURL(/[?&]t=/)
          await mustClick(gp.getByRole('button', { name: 'Email me a code' }), 'Email me a code')
          await mustSee(gp.locator('#pe-code'), 'the code box')
          await expectSaved('portal_guest_codes', `guest_id=eq.${guestId}&used_at=is.null&select=id`, 'the code', 30_000)
          await call(cfg, `/rest/v1/portal_guest_codes?guest_id=eq.${guestId}&used_at=is.null`, { method: 'PATCH', prefer: 'return=minimal', body: { code_hash: sha(`${guestId}:${CODE}`) } })
          await gp.locator('#pe-code').fill(CODE)
          await mustClick(gp.getByRole('button', { name: 'Sign in', exact: true }), 'Sign in')
          await mustSee(gp.getByText(MILESTONE).first(), 'the milestone')
          await mustSee(gp.getByText(EVIDENCE).first(), 'the published evidence')
          const accept = gp.getByRole('button', { name: 'Accept', exact: true })
          await expect(accept, 'Accept needs a comment').toBeDisabled()
          await gp.locator('textarea[id^="pe-comment-"]').first().fill(COMMENT)
          await mustClick(accept, 'Accept')
          await mustClick(gp.getByRole('dialog').getByRole('button', { name: 'Accept', exact: true }), 'confirm Accept')
          await mustSee(gp.getByText(/is accepted/).first(), 'the thank-you message')
        } finally {
          await ctx.close()
        }
      }, { a11y: 'advisory', limitMs: LIMITS.navMs, allowConsole: NAV_ABORT })

      await evidence.step('PE01-05 the sign-off is accepted, kept with its evidence, and the visit is recorded', async () => {
        const s = (await call(cfg, `/rest/v1/portal_signoffs?portal_id=eq.${portalId}&milestone_id=eq.${milestoneId}&select=status,comment,decided_email,evidence_snapshot`))?.[0]
        expect(s?.status).toBe('accepted')
        expect(s?.comment).toBe(COMMENT)
        expect(String(s?.decided_email || '').toLowerCase()).toBe(GUEST_EMAIL)
        expect(JSON.stringify(s?.evidence_snapshot || []), 'the evidence shown is kept').toContain(EVIDENCE)
        const kinds = ((await call(cfg, `/rest/v1/portal_activity?portal_id=eq.${portalId}&select=kind`)) || []).map((a) => a.kind)
        expect(kinds.length, 'guest activity recorded').toBeGreaterThan(0)
        await page.goto(`/platform/milestones/${milestoneId}?projectId=${baselineProjectId}`)
        await mustSee(page.getByText(/accepted/i).first(), 'the sign-off badge on the milestone')
      }, { a11y: 'advisory', allowConsole: NAV_ABORT })

      await evidence.step('PE01-06 Simulator: the learner opens Client Portal', async () => {
        const simUrl = process.env.E2E_SIMULATOR_URL || 'http://localhost:5174'
        if (!(await servedOrNoted(simUrl, 'Simulator'))) return
        const learner = await userRow(cfg, 'learner')
        simAccount = (await call(cfg, `/rest/v1/accounts?owner_user_id=eq.${learner?.id}&select=id`))?.[0]?.id || null
        if (simAccount) {
          await call(cfg, '/rest/v1/module_access_overrides?on_conflict=module_code,account_id', {
            method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
            body: { module_code: 'portal_evidence', account_id: simAccount, is_enabled: true, reason: REASON },
          })
        }
        const ctx = await newWindow(browser, { baseURL: simUrl, serviceWorkers: 'block' })
        const sp = await ctx.newPage()
        try {
          await signInAs(sp, 'learner', { path: '/simulator/login', button: /Sign in to Simulator/i, requireSidebar: false })
          await dismissOverlays(sp)
          await sp.goto('/simulator/practice-client-portal')
          await mustLoadPage(sp, /Client Portal/, 'Client Portal')
        } finally {
          await ctx.close()
        }
      }, { a11y: 'advisory', allowConsole: NAV_ABORT })
    } finally {
      const del = (p) => call(cfg, p, { method: 'DELETE', prefer: 'return=minimal' }).catch(() => {})
      const paths = itemId ? ((await call(cfg, `/rest/v1/portal_evidence_files?item_id=eq.${itemId}&source=eq.upload&select=storage_path`).catch(() => [])) || []).map((f) => f.storage_path) : []
      if (paths.length) await call(cfg, '/storage/v1/object/portal-evidence', { method: 'DELETE', body: { prefixes: paths } }).catch(() => {})
      await del(`/rest/v1/portal_activity?portal_id=eq.${portalId}`)
      await del(`/rest/v1/portal_signoffs?portal_id=eq.${portalId}`)
      if (itemId) await del(`/rest/v1/portal_evidence_files?item_id=eq.${itemId}`)
      await del(`/rest/v1/portal_evidence_items?portal_id=eq.${portalId}`)
      if (guestId) {
        await del(`/rest/v1/portal_guest_codes?guest_id=eq.${guestId}`)
        await del(`/rest/v1/client_portal_sessions?guest_id=eq.${guestId}`)
        await del(`/rest/v1/background_job_queue?dedupe_key=like.*${guestId}*`)
      }
      await del(`/rest/v1/background_job_queue?job_code=eq.portal.email&payload->>to=eq.${encodeURIComponent(GUEST_EMAIL)}`)
      await del(`/rest/v1/notifications?related_entity_id=eq.${milestoneId}`)
      await del(`/rest/v1/client_portal_guests?portal_id=eq.${portalId}`)
      await del(`/rest/v1/client_portal_sections?portal_id=eq.${portalId}`)
      await del(`/rest/v1/client_portal_configs?id=eq.${portalId}`)
      await del(`/rest/v1/milestones?id=eq.${milestoneId}`)
      await del(`/rest/v1/module_access_overrides?module_code=eq.portal_evidence&account_id=eq.${accountId}&reason=eq.${encodeURIComponent(REASON)}`)
      if (simAccount) await del(`/rest/v1/module_access_overrides?module_code=eq.portal_evidence&account_id=eq.${simAccount}&reason=eq.${encodeURIComponent(REASON)}`)
    }
  })
})
