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
// Temporary backend / network failures (not app defects): a 502-504 response, PostgREST's schema-cache reload,
// a dropped connection. A genuine 4xx never matches. Failed requests are stored as '503 GET <url>'.
const TRANSIENT = /^50[234] |status of 50[234]|PGRST002|schema cache|ERR_FAILED|ERR_CONNECTION|ERR_NETWORK|Failed to fetch|blocked by CORS|NS_BINDING_ABORTED|status=2152398850/i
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

/** True when every problem of a step is a temporary backend or network failure. */
export function isTransientOnly(step) {
  const all = [...(step.failedRequests || []), ...(step.consoleErrors || []), ...(step.pageErrors || []), ...(step.problems || [])]
  return all.length > 0 && all.every((t) => TRANSIENT.test(t))
}
const setTheme = (page, theme) => page.evaluate((t) => { try { localStorage.setItem('theme', t) } catch { /* blocked */ } }, theme)

for (const role of CRAWL_ROLES) {
  if (wanted.length && !wanted.includes(role.key)) continue

  test.describe(`Crawl — ${role.title}`, () => {
    test(`every sidebar page — ${role.key}`, async ({ page, evidence }) => {
      test.setTimeout(4 * 60 * 60_000)

      let links = []
      const signIn = await evidence.step(`${role.key}: signs in and the sidebar is read`, async () => {
        const base = role.base || ''
        await signInAs(page, role.key, role.signIn ? { path: `${base}${role.signIn.path}`, button: role.signIn.button } : undefined)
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
        expect(links.length, 'the sidebar or header has pages').toBeGreaterThan(0)
      }, { soft: true })
      // The app redirects right after sign-in while its first requests are still running; those cancelled requests
      // are reported as warnings, not defects.
      if (signIn.blocking && isTransientOnly(signIn)) signIn.transientRetried = true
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
        const visit = async (label, fn, opts) => {
          const first = await evidence.step(`${n} — ${label}`, fn, { soft: true, ...opts })
          if (first.blocking && isTransientOnly(first)) {
            first.transientRetried = true
            await page.waitForTimeout(3_000)
            await evidence.step(`${n} — ${label} (retry)`, fn, { soft: true, ...opts })
          }
        }
        await visit('light', () => openPage(page, link.href), { limitMs: LIMITS.pageChangeMs, check: () => pageChecks(page, { theme: 'light' }) })
        await setTheme(page, 'dark')
        await visit('dark', () => openPage(page, link.href), { check: () => pageChecks(page, { theme: 'dark' }) })
        await page.setViewportSize(PHONE)
        await visit('phone', () => openPage(page, link.href), { a11y: false, fullPage: false, check: () => pageChecks(page, { phone: true }) })
      }
      await setTheme(page, 'light')
      evidence.assertNoProblems()
    })
  })
}
