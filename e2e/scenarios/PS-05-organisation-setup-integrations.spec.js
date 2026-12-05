/**
 * PS-05 — Organisation setup, integrations, Admin — v1360 S7.
 */
import { newWindow } from '../helpers/window.js'
import { test, expect } from '../fixtures/evidence.js'
import { LIMITS } from '../helpers/vitals.js'
import {
  signInAs,
  signInLearner,
  dismissOverlays,
  mustSee,
  mustClick,
  mustLoadPage,
  expectSaved,
  saved,
  gateState,
} from './helpers.js'
import { call, config } from '../setup/provision-lib.mjs'
import { signInAdminApp } from '../helpers/signin.js'

async function signInOwner(page) {
  await signInAs(page, 'owner')
  await dismissOverlays(page)
}

async function signInAdmin(page) {
  const url = process.env.E2E_ADMIN_URL || 'http://localhost:5175'
  const user = process.env.E2E_ADMIN_USER
  const password = process.env.E2E_ADMIN_PASSWORD
  const secret = process.env.E2E_ADMIN_TOTP_SECRET
  if (!user || !password || !secret) {
    if (process.env.E2E_GATE_MODE === 'full') throw new Error('Set E2E_ADMIN_USER / PASSWORD / TOTP_SECRET for the full gate')
    test.info().annotations.push({ type: 'note', description: 'Admin sign-in not checked: E2E_ADMIN_* not set (smoke run)' })
    return false
  }
  await signInAdminApp(page, { url, user, password, secret })
  return true
}

/** In a full gate every app must be served; in a smoke run an app that is not running is noted, not failed. */
async function servedOrNoted(url, app) {
  const up = await fetch(url).then((r) => r.ok || r.status < 500).catch(() => false)
  if (up) return true
  if (process.env.E2E_GATE_MODE === 'full') throw new Error(`${app} is not served at ${url}`)
  test.info().annotations.push({ type: 'note', description: `${app} not served in this smoke run (${url}) — checked in the full gate` })
  return false
}

const RUN = Date.now().toString().slice(-6)
const HOOK = `Example Freight status hook ${RUN}`

test.describe('PS-05 Organisation setup and integrations', () => {
  test('regional settings, branding, roles, integrations, data rights, Admin, Simulator, Planner', async ({ page, evidence, browser }) => {
    test.setTimeout(30 * 60_000)

    await evidence.step('PS05-00 owner sign in', async () => {
      await signInOwner(page)
      await mustSee(page.locator('aside[aria-label="Sidebar navigation"]'), 'sidebar')
    }, { limitMs: LIMITS.navMs })

    await evidence.step('PS05-01 organisation regional settings', async () => {
      await page.goto('/platform/organisation/regional-format-settings')
      await mustLoadPage(page, /Regional & Format Settings/i, 'Regional & Format Settings')
      await mustSee(page.locator('main').getByText(/US Dollar|Currency/i).first(), 'the currency setting')
    }, { a11y: 'advisory', soft: true, limitMs: LIMITS.navMs })

    await evidence.step('PS05-02 branding', async () => {
      await page.goto('/platform/organisation/branding')
      await mustLoadPage(page, /Branding & Identity/i, 'Branding & Identity')
      await mustSee(page.locator('main').getByRole('button', { name: /Save changes/i }).first(), 'Save changes')
    }, { a11y: 'advisory', soft: true })

    await evidence.step('PS05-03 manage roles: empty role refused', async () => {
      await page.goto('/platform/admin/manage-roles')
      await mustLoadPage(page, /^Manage Roles$/, 'Manage Roles')
      await mustClick(page.locator('main').getByRole('button', { name: /^Create Role$/ }).first(), 'Create Role')
      await expect(page).toHaveURL(/manage-roles\/create/, { timeout: 20_000 })
      await mustLoadPage(page, /^Create Role$/, 'Create Role page')
      await mustClick(page.locator('main').getByRole('button', { name: /^Create Role$/ }).last(), 'Create Role (save)')
      await mustSee(page.getByText(/Role name is required|required/i).first(), 'the required-name message')
      await expect(page).toHaveURL(/manage-roles\/create/)
    }, { a11y: 'advisory', soft: true })

    await evidence.step('PS05-04 API keys page', async () => {
      await page.goto('/platform/organisation/integrations/api-keys')
      await mustLoadPage(page, /Integrations & Security/i, 'Integrations & Security')
      await mustSee(page.locator('main').getByRole('button', { name: /Create service account|Create key/i }).first(), 'API key controls')
    }, { a11y: 'advisory', soft: true })

    await evidence.step('PS05-05 webhooks: http refused, https saved', async () => {
      await page.goto('/platform/organisation/integrations/webhooks')
      await mustLoadPage(page, /Integrations & Security/i, 'Integrations & Security')
      const save = page.locator('main').getByRole('button', { name: /^Save endpoint$/ })
      await page.locator('#wh-name').fill(HOOK)
      await page.locator('#wh-url').fill('http://hooks.company.example/nidus')
      await mustClick(save, 'Save endpoint')
      await mustSee(page.getByRole('alert').filter({ hasText: /https:\/\//i }).first(), 'the https-only message')
      expect(await saved('webhook_endpoints', `name=eq.${encodeURIComponent(HOOK)}&select=id`), 'no row for an http address').toHaveLength(0)
      await page.locator('#wh-url').fill('https://hooks.company.example/nidus')
      await mustClick(save, 'Save endpoint')
      const [row] = await expectSaved('webhook_endpoints', `name=eq.${encodeURIComponent(HOOK)}&select=id,endpoint_reference,account_id`, 'the webhook endpoint')
      try {
        const { accountId } = gateState()
        if (accountId) expect(row.account_id, 'endpoint saved to the owner\'s organisation').toBe(accountId)
        await dismissOverlays(page)
      } finally {
        // The address is fictional: remove the endpoint so no delivery is attempted after the run.
        await call(config(), `/rest/v1/webhook_endpoints?id=eq.${row.id}`, { method: 'DELETE' })
      }
    }, { a11y: 'advisory', soft: true, limitMs: LIMITS.saveMs })

    await evidence.step('PS05-06 single sign-on form', async () => {
      await page.goto('/platform/organisation/integrations/sso')
      await mustLoadPage(page, /Integrations & Security/i, 'Integrations & Security')
      await mustSee(page.locator('main').getByRole('button', { name: /Save connection/i }).first(), 'Save connection')
    }, { a11y: 'advisory', soft: true })

    await evidence.step('PS05-07 data export & deletion', async () => {
      await page.goto('/platform/organisation/data-export')
      await mustLoadPage(page, /Data export & deletion/i, 'Data export & deletion')
      // Not clicked: a real export / deletion request runs background jobs on the gate organisation.
      await mustSee(page.locator('main').getByRole('button', { name: /Request export/i }).first(), 'Request export')
    }, { a11y: 'advisory', soft: true })

    await evidence.step('PS05-12 Admin sign-in with TOTP', async () => {
      const adminUrl = process.env.E2E_ADMIN_URL || 'http://localhost:5175'
      if (!(await servedOrNoted(adminUrl, 'Admin'))) return
      const ctx = await newWindow(browser, { baseURL: adminUrl, serviceWorkers: 'block' })
      const ap = await ctx.newPage()
      try {
        if (await signInAdmin(ap)) await mustLoadPage(ap, /\S/, 'Admin home')
      } finally {
        await ctx.close()
      }
    }, { soft: true, a11y: 'advisory' })

    await evidence.step('PS05-14 Simulator learner', async () => {
      const simUrl = process.env.E2E_SIMULATOR_URL || 'http://localhost:5174'
      if (!(await servedOrNoted(simUrl, 'Simulator'))) return
      const ctx = await newWindow(browser, { baseURL: simUrl, serviceWorkers: 'block' })
      const sp = await ctx.newPage()
      try {
        await signInLearner(sp)
        await mustLoadPage(sp, /\S/, 'Simulator home')
      } finally {
        await ctx.close()
      }
    }, { soft: true, a11y: 'advisory' })

    await evidence.step('PS05-15 Planner sign-in', async () => {
      const plannerUrl = process.env.E2E_PLANNER_URL || 'http://localhost:5176'
      if (!(await servedOrNoted(plannerUrl, 'Planner'))) return
      const ctx = await newWindow(browser, { baseURL: plannerUrl, serviceWorkers: 'block' })
      const pp = await ctx.newPage()
      try {
        await signInAs(pp, 'planner', { path: '/login', button: /Sign in/i })
        await mustLoadPage(pp, /\S/, 'Planner home')
      } finally {
        await ctx.close()
      }
    }, { soft: true, a11y: 'advisory' })

    // v1360 S10 G1: soft steps let the scenario run to the end; any failed or blocking step fails the test here.
    evidence.assertNoProblems()
  })
})
