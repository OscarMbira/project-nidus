/* global fetch, process, setTimeout */
/**
 * TB-01 — Simulator training teams end to end (v1373). Run on its own in Chromium, Firefox and Edge:
 *   npx playwright test -c e2e/playwright.config.js --project=scenarios-chromium e2e/scenarios/TB-01
 *
 * Needs: the Simulator served (E2E_SIMULATOR_URL) and the module switched on in Admin
 * (Module access › sim_training_buyers — the gate cannot change admin.feature_flags).
 *
 *   1. a team is made for the learner persona with a claimed seat (service key, as a Paynow payment would);
 *   2. the owner invites an instructor; the invitation is listed;
 *   3. the owner makes a cohort with the learner in it;
 *   4. the owner sets a learning-path assignment with a due date;
 *   5. the learner sees the assignment in My training;
 *   6. a certificate is awarded on the team (service key, as the sim_training.certificate_check job does);
 *      the public check page shows it as Valid without signing in;
 *   7. the owner revokes it with a reason; the public page shows Revoked.
 * Clean-up removes everything it added.
 */
import { test, expect } from '../fixtures/evidence.js'
import { LIMITS } from '../helpers/vitals.js'
import { call, config } from '../setup/provision-lib.mjs'
import { PERSONAS } from '../setup/personas.js'
import { randomUUID } from 'node:crypto'
import { newWindow } from '../helpers/window.js'
import { signInAs, dismissOverlays, mustSee, mustClick, mustLoadPage } from './helpers.js'

const RUN = Date.now().toString().slice(-6)
const TEAM = `Example gate academy ${RUN}`
const COHORT = `Example gate intake ${RUN}`
const ASSIGNMENT = `Example gate path ${RUN}`
const CERT_NO = `TB01-${RUN}`
const INSTRUCTOR_EMAIL = `head.of.training.${RUN}@company.example`
const NO_PAGE = { a11y: false, screenshot: false }
const NAV_ABORT = [/^Error$/, /\[accountResolution\] getAccessibleWorkspaces/, /downloadable font: download failed/]
const SIM_URL = process.env.E2E_SIMULATOR_URL || 'http://localhost:5174'
const BASE = '/simulator/practice-training-team'
const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10)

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

test.describe('TB-01 Simulator training teams', () => {
  test('team, instructor invite, cohort, assignment, My training, certificate check, revoke', async ({ browser, evidence }) => {
    test.setTimeout(10 * 60_000)
    const cfg = config()
    const up = await fetch(SIM_URL).then((r) => r.ok || r.status < 500).catch(() => false)
    if (!up) {
      if (process.env.E2E_GATE_MODE === 'full') throw new Error(`Simulator is not served at ${SIM_URL}`)
      test.info().annotations.push({ type: 'note', description: `Simulator not served in this smoke run (${SIM_URL}) — checked in the full gate` })
      return
    }
    const teamId = randomUUID()
    const seatId = randomUUID()
    const certId = randomUUID()
    let authId = null
    let userId = null
    let cohortId = null

    try {
      await evidence.step('TB01-01 a team for the learner with a claimed seat', async () => {
        const [u] = (await call(cfg, `/rest/v1/users?email=eq.${encodeURIComponent(PERSONAS.learner.email)}&select=id,auth_user_id`)) || []
        authId = u?.auth_user_id
        userId = u?.id
        expect(authId, 'the learner persona (setup-provision)').toBeTruthy()
        await simCall(cfg, '/rest/v1/team_subscriptions', {
          method: 'POST', prefer: 'return=minimal',
          body: { id: teamId, owner_user_id: authId, team_name: TEAM, seat_limit: 5, status: 'active', billing_cycle: 'monthly',
                  started_at: new Date().toISOString(), expires_at: new Date(Date.now() + 30 * 86_400_000).toISOString() },
        })
        await simCall(cfg, '/rest/v1/team_subscription_seats', {
          method: 'POST', prefer: 'return=minimal',
          body: { id: seatId, team_subscription_id: teamId, invited_email: PERSONAS.learner.email, invited_name: PERSONAS.learner.fullName,
                  user_id: authId, status: 'claimed', invited_by: authId, claimed_at: new Date(Date.now() - 60_000).toISOString() },
        })
      }, NO_PAGE)

      const ctx = await newWindow(browser, { baseURL: SIM_URL, serviceWorkers: 'block' })
      const sp = await ctx.newPage()
      try {
        await evidence.step('TB01-02 the owner invites an instructor', async () => {
          await signInAs(sp, 'learner', { path: '/simulator/login', button: /Sign in to Simulator/i, requireSidebar: false })
          await dismissOverlays(sp)
          await sp.goto(`${BASE}?team=${teamId}&tab=seats`)
          await mustLoadPage(sp, new RegExp(TEAM), 'the training team page')
          if (await sp.getByText(/Training teams are not switched on/).count()) {
            throw new Error('Switch module.sim_training_buyers on in Admin (Module access) before running TB-01')
          }
          await sp.locator('#tb-ins-email').fill(INSTRUCTOR_EMAIL)
          await sp.locator('#tb-ins-name').fill('Head of Training')
          await mustClick(sp.getByRole('button', { name: 'Invite instructor' }), 'Invite instructor')
          await mustClick(sp.getByRole('button', { name: 'OK', exact: true }), 'OK', 60_000)
          await simSaved(cfg, `/rest/v1/training_instructors?team_id=eq.${teamId}&email=eq.${encodeURIComponent(INSTRUCTOR_EMAIL)}&select=id`, 'the instructor invitation')
          await mustSee(sp.getByText(INSTRUCTOR_EMAIL).first(), 'the invitation in the list')
        }, { a11y: 'advisory', limitMs: LIMITS.navMs, allowConsole: NAV_ABORT })

        await evidence.step('TB01-03 the owner makes a cohort with the learner', async () => {
          await sp.goto(`${BASE}/cohorts/new?team=${teamId}`)
          await mustLoadPage(sp, /New cohort/, 'the new cohort page')
          await sp.locator('#tc-name').fill(COHORT)
          await mustClick(sp.getByRole('checkbox', { name: new RegExp(PERSONAS.learner.email.replace(/[.]/g, '\\.')) }), 'the learner')
          await mustClick(sp.getByRole('button', { name: 'Save', exact: true }), 'Save')
          await mustClick(sp.getByRole('button', { name: 'OK', exact: true }), 'OK', 60_000)
          const rows = await simSaved(cfg, `/rest/v1/training_cohorts?team_id=eq.${teamId}&name=eq.${encodeURIComponent(COHORT)}&select=id`, 'the cohort')
          cohortId = rows[0].id
          await simSaved(cfg, `/rest/v1/training_cohort_members?cohort_id=eq.${cohortId}&seat_id=eq.${seatId}&select=cohort_id`, 'the cohort member')
        }, { a11y: 'advisory', limitMs: LIMITS.navMs, allowConsole: NAV_ABORT })

        await evidence.step('TB01-04 the owner sets a learning-path assignment', async () => {
          await sp.goto(`${BASE}/assignments/new?cohort=${cohortId}`)
          await mustLoadPage(sp, /New assignment/, 'the new assignment page')
          await sp.locator('#ta-kind').selectOption('path')
          await sp.locator('#ta-title').fill(ASSIGNMENT)
          await mustClick(sp.locator('#ta-path'), 'the learning path list')
          await mustClick(sp.getByRole('listbox').getByRole('option').first(), 'a learning path')
          await sp.locator('#ta-due').fill(day(14)).catch(() => {}) // the due date is optional
          await mustClick(sp.getByRole('button', { name: 'Save', exact: true }), 'Save')
          await mustClick(sp.getByRole('button', { name: 'OK', exact: true }), 'OK', 60_000)
          await simSaved(cfg, `/rest/v1/training_assignments?cohort_id=eq.${cohortId}&title=eq.${encodeURIComponent(ASSIGNMENT)}&select=id`, 'the assignment')
        }, { a11y: 'advisory', limitMs: LIMITS.navMs, allowConsole: NAV_ABORT })

        await evidence.step('TB01-05 the learner sees the assignment in My training', async () => {
          await sp.goto(`${BASE}/my`)
          await mustLoadPage(sp, /My training/, 'My training')
          await mustSee(sp.getByText(ASSIGNMENT).first(), 'the assignment')
        }, { a11y: 'advisory', limitMs: LIMITS.navMs, allowConsole: NAV_ABORT })

        await evidence.step('TB01-06 a certificate on the team; the public page shows Valid', async () => {
          await simCall(cfg, '/rest/v1/certificates', {
            method: 'POST', prefer: 'return=minimal',
            body: { id: certId, user_id: authId, certificate_type: 'role_mastery', certificate_name: 'Example gate certificate',
                    issue_date: new Date().toISOString(), certificate_number: CERT_NO, verification_code: randomUUID().replace(/-/g, ''),
                    score: 80, metadata: { issued_by: 'gate', template_code: 'tb01_gate' }, is_verified: true, status: 'valid',
                    competency_levels: [], team_id: teamId, template_code: 'tb01_gate' },
          })
          const anon = await newWindow(browser, { baseURL: SIM_URL, serviceWorkers: 'block' })
          const vp = await anon.newPage()
          try {
            await vp.goto(`/verify/${CERT_NO}`)
            await mustSee(vp.getByText(CERT_NO).first(), 'the certificate number', 30_000)
            await mustSee(vp.getByText('Valid', { exact: true }).first(), 'Valid')
          } finally {
            await anon.close()
          }
        }, { a11y: 'advisory', limitMs: LIMITS.navMs, allowConsole: NAV_ABORT })

        await evidence.step('TB01-07 the owner revokes it; the public page shows Revoked', async () => {
          await sp.goto(`${BASE}/learners/${seatId}`)
          await mustSee(sp.getByText(CERT_NO).first(), 'the certificate on the learner page', 30_000)
          await mustClick(sp.getByRole('button', { name: 'Revoke', exact: true }).first(), 'Revoke')
          const confirm = sp.getByRole('button', { name: 'Revoke certificate' })
          await expect(confirm, 'Revoke needs a reason').toBeDisabled()
          await sp.locator(`#rv-${certId}`).fill('Awarded in error during the gate run.')
          await mustClick(confirm, 'Revoke certificate')
          await mustClick(sp.getByRole('button', { name: 'OK', exact: true }), 'OK', 60_000)
          await simSaved(cfg, `/rest/v1/certificates?id=eq.${certId}&status=eq.revoked&select=id`, 'the revoked certificate')
          const anon = await newWindow(browser, { baseURL: SIM_URL, serviceWorkers: 'block' })
          const vp = await anon.newPage()
          try {
            await vp.goto(`/verify/${CERT_NO}`)
            await mustSee(vp.getByText('Revoked', { exact: true }).first(), 'Revoked', 30_000)
            await mustSee(vp.getByText(/It is no longer valid/).first(), 'the revoked notice')
          } finally {
            await anon.close()
          }
        }, { a11y: 'advisory', limitMs: LIMITS.navMs, allowConsole: NAV_ABORT })
      } finally {
        await ctx.close()
      }
    } finally {
      const del = (p) => simCall(cfg, p, { method: 'DELETE', prefer: 'return=minimal' }).catch(() => {})
      const pdel = (p) => call(cfg, p, { method: 'DELETE', prefer: 'return=minimal' }).catch(() => {})
      await del(`/rest/v1/certificates?id=eq.${certId}`)
      await del(`/rest/v1/team_subscriptions?id=eq.${teamId}`) // seats, instructors, cohorts, assignments, payments cascade
      await pdel(`/rest/v1/background_job_queue?dedupe_key=like.*${certId}*`)
      if (userId) await pdel(`/rest/v1/notifications?user_id=eq.${userId}&notification_category=eq.sim_training&created_at=gte.${encodeURIComponent(new Date(Date.now() - 20 * 60_000).toISOString())}`)
    }
  })
})
