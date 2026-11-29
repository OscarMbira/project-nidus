/**
 * v1360 S2 helper: for each page with accessibility problems in a crawl run, open it on the DEVELOPMENT server
 * (React records which source line rendered each element) and print file:line for every failing element.
 *
 *   E2E_SERVE=dev node e2e/tools/locate-a11y.mjs <run-folder> [role=pm]
 * Needs `vite` running for Platform on :5173. Prints only; changes nothing.
 */
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { signInAs } from '../helpers/signin.js'

const [runDir, role = 'pm'] = process.argv.slice(2)
const base = 'http://localhost:5173'
const pages = new Map()
for (const d of fs.readdirSync(runDir)) {
  const f = path.join(runDir, d, 'record.json')
  if (!d.startsWith('crawl-') || !fs.existsSync(f)) continue
  for (const s of JSON.parse(fs.readFileSync(f, 'utf8')).steps || []) {
    if (!s.a11y?.blocking?.length) continue
    const u = new URL(s.url)
    const theme = /— dark/.test(s.name) ? 'dark' : /— phone/.test(s.name) ? 'light' : 'light'
    const key = u.pathname + u.search
    if (!pages.has(key)) pages.set(key, new Set())
    pages.get(key).add(theme)
  }
}

const browser = await chromium.launch()
const ctx = await browser.newContext({ baseURL: base, viewport: { width: 1280, height: 800 } })
const page = await ctx.newPage()
// The development server compiles each module on first request: allow slow first loads.
page.setDefaultNavigationTimeout(180_000)
page.setDefaultTimeout(120_000)
await page.goto('/platform/login', { waitUntil: 'load' })
await signInAs(page, role)
for (const [p, themes] of pages) {
  for (const theme of themes) {
    await page.evaluate((t) => localStorage.setItem('theme', t), theme)
    await page.goto(p, { waitUntil: 'domcontentloaded' })
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})
    await page.waitForTimeout(1500)
    const res = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
    const bad = res.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')
    if (!bad.length) continue
    console.log(`\n${p} [${theme}]`)
    for (const v of bad) {
      for (const n of v.nodes) {
        const src = await page.evaluate((sel) => {
          const el = document.querySelector(sel)
          if (!el) return null
          const k = Object.keys(el).find((x) => x.startsWith('__reactFiber$'))
          let f = k ? el[k] : null
          const out = []
          while (f && out.length < 3) {
            if (f._debugSource) out.push(`${f._debugSource.fileName.replace(/.*project-nidus[\\/]/, '')}:${f._debugSource.lineNumber}`)
            f = f._debugOwner || f.return
          }
          return out.join(' < ')
        }, String(n.target[0])).catch(() => null)
        console.log(`  ${v.id}: ${src || '(no source)'}  ${(n.failureSummary || '').split('\n')[1]?.trim().slice(0, 110) || ''}`)
      }
    }
  }
}
await browser.close()
