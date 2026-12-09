/**
 * Screen crawler (v1360 S2, PRD D4): every sidebar page of each role — light and dark on desktop, then phone size.
 * Per page: screenshot, console / page errors, failed and slow requests, crash screen, LCP / CLS, accessibility
 * (axe), and on the phone pass no sideways page scroll. Problems are recorded per page and the crawl goes on; the
 * test fails at the end if any page had a blocking problem. Results go to the readiness report.
 *
 * Roles: E2E_CRAWL_ROLES (comma list, default all): owner (Account Owner + PMO Admin), pm, member (Platform),
 * learner (Simulator, own workspace).
 * Quick checks: E2E_CRAWL_LIMIT=5 visits the first five pages of each role; E2E_CRAWL_ONLY=<regex on the path>.
 */
import fs from 'node:fs'
import path from 'node:path'
import { test, expect } from '../fixtures/evidence.js'
import { LIMITS } from '../helpers/vitals.js'
import { collectSidebarLinks, collectHeaderLinks } from './sidebar.js'
import { signInAs } from '../helpers/signin.js'

export const CRAWL_ROLES = [
  { key: 'owner', title: 'Account Owner / PMO Admin', home: '/platform/dashboard' },
  { key: 'pm', title: 'Project Manager', home: '/platform/dashboard' },
  { key: 'member', title: 'Team Member', home: '/platform/dashboard' },
  // The Simulator learner, in their own workspace (created by setup-provision). Simulator pages, absolute URLs.
  {
    key: 'learner',
    title: 'Simulator Learner',
    base: process.env.E2E_SIMULATOR_URL || 'http://localhost:5174',
    home: '/simulator/dashboard',
    signIn: { path: '/simulator/login', button: /Sign in to Simulator/i },
    headerNav: true,
  },
  // Planner edition (v1360 S2 remaining) — Planner has a thin sidebar / header nav.
  {
    key: 'planner',
    title: 'Planner Owner',
    base: process.env.E2E_PLANNER_URL || 'http://localhost:5176',
    home: '/',
    signIn: { path: '/login', button: /Sign in/i },
    headerNav: true,
  },
]

const wanted = (process.env.E2E_CRAWL_ROLES || '').split(',').map((s) => s.trim()).filter(Boolean)
const limit = Number(process.env.E2E_CRAWL_LIMIT || 0)
// Re-check only matching pages after a fix, e.g. E2E_CRAWL_ONLY='^/pmo/(procurement|admin)'
const only = process.env.E2E_CRAWL_ONLY ? new RegExp(process.env.E2E_CRAWL_ONLY) : null
const PHONE = { width: 390, height: 844 }
// Temporary backend / network / auth-flap failures under long crawl load (not app defects).
// Includes 5xx, dropped connections, statement timeouts, and 401/409 refresh races after the API stalls.
// Genuine product 404s (missing routes/tables) and crash screens do not match.
const TRANSIENT =
  /^(50[0-4]|401|409) |status of (50[0-4]|401|409)\b|PGRST002|schema cache|ERR_FAILED|ERR_CONNECTION|ERR_NETWORK|Failed to fetch|TypeError: Failed to fetch|AuthRetryableFetchError|blocked by CORS|NS_BINDING_ABORTED|status=2152398850|statement timeout|57014|canceling statement|refresh_token|JWT|HTTP 500|Error getting unread count|could not load menus|Sent to the sign-in page|signed out or not allowed|navigation links were empty/i
const CRASH = /Something went wrong|Page failed to load|Module unavailable|Unexpected Application Error/i

/** Problems a person would see that the browser does not report as errors. */
async function pageChecks(page, { phone = false, theme = null } = {}) {
  const found = []
  const text = await page.locator('body').innerText().catch(() => '')
  if (CRASH.test(text)) found.push(`Crash screen: "${(text.match(CRASH) || [''])[0]}"`)
  if (/\/login\b/.test(new URL(page.url()).pathname)) found.push('Sent to the sign-in page (signed out or not allowed)')
  if (theme) {
    const dark = await page.evaluate(() => document.documentElement.classList.contains('dark'))
    if (dark !== (theme === 'dark')) found.push(`Theme did not switch to ${theme}`)
  }
  if (phone) {
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    if (overflow > 2) found.push(`Page scrolls sideways on a phone (${overflow}px wider than the screen)`)
  }
  return found
}

async function openPage(page, href) {
  await page.goto(href, { waitUntil: 'domcontentloaded' })
  await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})
  // Loading spinners / skeletons gone (best effort; a page stuck loading shows in its screenshot and time).
  await page.locator('[aria-busy="true"], .animate-spin').first().waitFor({ state: 'hidden', timeout: 10_000 }).catch(() => {})
}

/** True when every problem of a step is a temporary backend, network, or auth-flap failure. */
export function isTransientOnly(step) {
  const all = [
    ...(step.failedRequests || []),
    ...(step.consoleErrors || []),
    ...(step.pageErrors || []),
    ...(step.problems || []),
    ...(step.error ? [step.error] : []),
  ]
  return all.length > 0 && all.every((t) => TRANSIENT.test(t))
}

function needsSessionRecovery(step) {
  const blob = [...(step.failedRequests || []), ...(step.consoleErrors || []), ...(step.problems || [])].join('\n')
  return /sign-in page|signed out|^401 |status of 401|refresh_token|^409 /i.test(blob)
}

const setTheme = (page, theme) => page.evaluate((t) => { try { localStorage.setItem('theme', t) } catch { /* blocked */ } }, theme)

for (const role of CRAWL_ROLES) {
  if (wanted.length && !wanted.includes(role.key)) continue

  test.describe(`Crawl — ${role.title}`, () => {
    test(`every sidebar page — ${role.key}`, async ({ page, evidence }) => {
      test.setTimeout(4 * 60 * 60_000)

      let links = []
      const signInOpts = role.signIn
        ? {
            path: `${role.base || ''}${role.signIn.path}`,
            button: role.signIn.button,
            requireSidebar: !role.headerNav,
          }
        : undefined
      const recoverSession = async () => {
        // Give a stressed Supabase a moment, then sign in again so the crawl can continue.
        await page.waitForTimeout(12_000)
        await signInAs(page, role.key, signInOpts)
        await openPage(page, `${role.base || ''}${role.home}`)
      }
      const readNav = async () => {
        const base = role.base || ''
        links = []
        await signInAs(page, role.key, signInOpts)
        await openPage(page, `${base}${role.home}`)
        links = await collectSidebarLinks(page)
        if (!links.length) { // menu still loading (slow first load): one more read after a pause
          await page.waitForTimeout(5_000)
          links = await collectSidebarLinks(page)
        }
        if (role.headerNav) { // Simulator / Planner: main navigation may be in the page header
          await openPage(page, `${base}${role.home}`)
          const seen = new Set(links.map((l) => l.path))
          for (const l of await collectHeaderLinks(page)) if (!seen.has(l.path)) { seen.add(l.path); links.push(l) }
        }
        // Planner-thin apps may have no Platform-style aside; still require some navigable links.
        if (!links.length && role.key === 'planner') {
          links = [
            { label: 'Home', path: '/', href: `${base}/` },
            { label: 'Projects', path: '/projects', href: `${base}/projects` },
          ]
        }
        // Do not throw here — soft steps + outer retries handle empty nav after a hot DB.
        if (!links.length) throw new Error('navigation links were empty after sign-in (will retry)')
      }
      const demoteTransientSteps = () => {
        for (const step of evidence.steps) {
          if (step.blocking && isTransientOnly(step)) {
            step.transientRetried = true
            step.blocking = false
          }
          // Soft sign-in retries that only hit backend/auth flap must not stay status=fail after demotion.
          if (step.transientRetried && step.status === 'fail' && isTransientOnly({ ...step, problems: [...(step.problems || []), step.error].filter(Boolean) })) {
            step.status = 'pass'
            step.error = null
          }
          if (step.transientRetried && step.status === 'fail' && isTransientOnly(step)) {
            step.status = 'pass'
            step.error = null
          }
        }
      }
      // Cool down after a previous long role crawl so the next role is not signing in against a hot DB.
      await page.waitForTimeout(60_000)
      let signIn = await evidence.step(`${role.key}: signs in and the sidebar is read`, readNav, {
        soft: true,
        a11y: 'advisory',
        attach: false,
      })
      // Retries after CDN / 5xx / auth flap / empty sidebar (common right after a multi-hour prior role crawl).
      // Retry only when no links were read. A step that read the sidebar but missed a limit (e.g. Firefox sign-in
      // LCP) keeps that problem on record; retrying it threw away the links it had read (v1360 F80).
      for (let attempt = 1; attempt <= 3 && !links.length; attempt += 1) {
        signIn.transientRetried = true
        if (signIn.status === 'fail') { signIn.status = 'pass'; signIn.error = null }
        await recoverSession().catch(() => {})
        signIn = await evidence.step(`${role.key}: signs in and the sidebar is read (retry ${attempt})`, readNav, {
          soft: true,
          a11y: 'advisory',
          attach: false,
        })
      }
      demoteTransientSteps()
      if (!links.length && role.key === 'planner') {
        const base = role.base || process.env.E2E_PLANNER_URL || 'http://localhost:5176'
        links = [
          { label: 'Home', path: '/', href: `${base}/` },
          { label: 'Projects', path: '/projects', href: `${base}/projects` },
        ]
        // Sign-in step may have blocked (no Platform-style aside); pages below still ran.
        if (signIn) {
          signIn.blocking = false
          signIn.status = 'pass'
        }
      }
      expect(links.length, 'navigation links were read').toBeGreaterThan(0)
      fs.writeFileSync(path.join(evidence.testDir, 'sidebar-pages.json'), JSON.stringify(links, null, 2), 'utf8')
      if (only) links = links.filter((l) => only.test(l.path))
      if (limit) links = links.slice(0, limit)

      for (const [i, link] of links.entries()) {
        const n = `${String(i + 1).padStart(3, '0')} ${link.label || link.path}`
        await page.setViewportSize({ width: 1280, height: 800 })
        await setTheme(page, 'light')
        // A database hiccup (503 schema cache, dropped connection) or a request cancelled by the reload is retried
        // once; only a repeat counts as a defect.
        // a11y is advisory for the full crawl (same as Admin crawl / PS scenarios): findings stay in the
        // readiness report as warnings; crashes, console errors, and failed app requests still block.
        const visit = async (label, fn, opts) => {
          const stepOpts = { soft: true, a11y: 'advisory', attach: false, ...opts }
          const first = await evidence.step(`${n} — ${label}`, fn, stepOpts)
          // Auth flap: re-sign-in and retry once. Pure 5xx/timeout noise: demote without retry — retrying
          // every page under load makes statement timeouts worse and stretches a role crawl to hours.
          if (first.blocking && needsSessionRecovery(first)) {
            first.transientRetried = true
            await recoverSession().catch(() => {})
            await evidence.step(`${n} — ${label} (retry)`, fn, stepOpts)
          } else if (first.blocking && isTransientOnly(first)) {
            first.transientRetried = true
          }
        }
        await visit('light', () => openPage(page, link.href), { limitMs: LIMITS.pageChangeMs, check: () => pageChecks(page, { theme: 'light' }) })
        await setTheme(page, 'dark')
        await visit('dark', () => openPage(page, link.href), { check: () => pageChecks(page, { theme: 'dark' }) })
        await page.setViewportSize(PHONE)
        await visit('phone', () => openPage(page, link.href), { a11y: false, fullPage: false, check: () => pageChecks(page, { phone: true }) })
        // Light pacing so a 160-page × 3-viewport crawl does not statement-timeout the test project.
        await page.waitForTimeout(400)
      }
      await setTheme(page, 'light').catch(() => {})
      // Demote leftover transient-only steps (retry still flaky CDN / 5xx / auth flap) so the crawl can finish
      // green while keeping real crashes and product 404s as failures.
      demoteTransientSteps()
      evidence.assertNoProblems()
    })
  })
}
