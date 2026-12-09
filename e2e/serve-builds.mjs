#!/usr/bin/env node
/**
 * Build Platform, Simulator and Planner and serve the built files on their usual ports (v1360 S0, D8 / G13).
 * Timings measured against development servers are meaningless (unbundled modules, dev-only warnings), so the gate
 * tests production builds.
 *
 *   node e2e/serve-builds.mjs                 build, then serve until Ctrl+C
 *   node e2e/serve-builds.mjs --build-only    build only (the gate's Playwright config serves them itself)
 *   node e2e/serve-builds.mjs --skip-build    serve the existing builds
 *   --apps platform,planner                   a subset
 */
import './load-env.mjs'
import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
export const ROOT = path.join(__dirname, '..')

const portOf = (url, fallback) => {
  try { return Number(new URL(url).port) || fallback } catch { return fallback }
}

export const APPS = {
  platform: { pkg: '@nidus/platform-app', url: process.env.E2E_PLATFORM_URL || 'http://localhost:5173', port: 5173 },
  simulator: { pkg: '@nidus/simulator-app', url: process.env.E2E_SIMULATOR_URL || 'http://localhost:5174', port: 5174 },
  planner: { pkg: '@nidus/planner-app', url: process.env.E2E_PLANNER_URL || 'http://localhost:5176', port: 5176 },
}
for (const app of Object.values(APPS)) app.port = portOf(app.url, app.port)

/** The bare Vite preview command for one app (listens on [::1] on this machine). */
export function vitePreviewCommand(name) {
  const app = APPS[name]
  if (!app) throw new Error(`Unknown app "${name}"`)
  return `pnpm --filter ${app.pkg} exec vite preview --port ${app.port} --strictPort --host localhost`
}

/**
 * The command that serves one app's built files (also used by playwright.config.js webServer): Vite preview plus
 * a 127.0.0.1 relay, so Firefox does not wait ~2 s per connection (v1360 F81, see loopback-preview.mjs).
 */
export function previewCommand(name) {
  if (!APPS[name]) throw new Error(`Unknown app "${name}"`)
  return `node "${path.join(__dirname, 'loopback-preview.mjs')}" ${name}`
}

export function selectedApps(argv = process.argv) {
  const i = argv.indexOf('--apps')
  const names = i >= 0 ? String(argv[i + 1] || '').split(',').map((s) => s.trim()).filter(Boolean) : Object.keys(APPS)
  for (const n of names) if (!APPS[n]) throw new Error(`Unknown app "${n}" (use ${Object.keys(APPS).join(', ')})`)
  return names
}

const run = (cmd) => new Promise((resolve, reject) => {
  const child = spawn(cmd, { cwd: ROOT, stdio: 'inherit', shell: true })
  child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`"${cmd}" exited with ${code}`))))
})

/** One app at a time: three Vite builds side by side exhaust a 4-core machine. */
export async function buildApps(names) {
  const filters = names.map((n) => `--filter=${APPS[n].pkg}`).join(' ')
  await run(`pnpm exec turbo build ${filters} --concurrency=1`)
  // A secret in a browser bundle stops the gate before any test runs (v1360 finding).
  await run('node scripts/check-bundle-secrets.mjs')
}

async function waitForUrl(url, timeoutMs = 120_000) {
  const until = Date.now() + timeoutMs
  while (Date.now() < until) {
    try {
      const res = await fetch(url)
      if (res.ok) return
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error(`${url} did not start within ${timeoutMs / 1000} s`)
}

async function main() {
  const names = selectedApps()
  if (!process.argv.includes('--skip-build')) await buildApps(names)
  if (process.argv.includes('--build-only')) return
  const children = names.map((n) => spawn(previewCommand(n), { cwd: ROOT, stdio: 'inherit', shell: true }))
  const stop = () => { for (const c of children) c.kill(); process.exit(0) }
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
  await Promise.all(names.map((n) => waitForUrl(APPS[n].url)))
  console.log(`\nServing production builds: ${names.map((n) => `${n} ${APPS[n].url}`).join(', ')} — Ctrl+C to stop.`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(e.message || e); process.exit(1) })
}
