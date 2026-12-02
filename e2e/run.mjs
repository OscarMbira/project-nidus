#!/usr/bin/env node
/**
 * Cross-platform Playwright launcher.
 * Usage: node e2e/run.mjs smoke|gate|list|-- …playwright args
 *   --skip-build   reuse the existing production builds (default: build first unless E2E_SERVE=dev)
 */
import './load-env.mjs'
import { spawn } from 'node:child_process'
import { buildApps, selectedApps } from './serve-builds.mjs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(__dirname, '..')
const mode = process.argv[2]
const skipBuild = process.argv.includes('--skip-build')
const extra = process.argv.slice(3).filter((a) => a !== '--skip-build')

const env = { ...process.env }
let args = ['test', `--config=${path.join('e2e', 'playwright.config.js')}`]

if (mode === 'smoke') {
  env.E2E_GATE_MODE = 'smoke'
  // platform-chromium already depends on setup-platform / setup-provision. Passing
  // setup-platform as an explicit project together with a smoke file path makes
  // Playwright report "No tests found" (setup projects do not match that file).
  // Use forward slashes: Playwright treats file args as regex, and Windows `\s`
  // would be read as a whitespace class ("No tests found").
  args = args.concat([
    '--project=platform-chromium',
    'e2e/smoke/pr-smoke.spec.js',
  ])
} else if (mode === 'gate') {
  env.E2E_GATE_MODE = 'full'
} else if (mode === 'list') {
  env.E2E_REPORT = 'off'
  args.push('--list')
} else if (mode === '--') {
  args = args.concat(extra)
} else {
  console.error('Usage: node e2e/run.mjs smoke|gate|list|-- [playwright args]')
  process.exit(1)
}

args = args.concat(mode === '--' ? [] : extra)

if (mode !== 'list' && env.E2E_SERVE !== 'dev' && !skipBuild) {
  await buildApps(selectedApps(['--apps', 'platform,simulator,planner']))
}

// Keep Windows awake while the run lasts (a sleeping PC broke an overnight crawl with "network suspended").
// SetThreadExecutionState only holds while this helper runs; no power setting is changed.
let keepAwake = null
if (process.platform === 'win32' && mode !== 'list') {
  const ps = "Add-Type -Name P -Namespace W -MemberDefinition '[DllImport(\"kernel32.dll\")] public static extern uint SetThreadExecutionState(uint f);'; while ($true) { [W.P]::SetThreadExecutionState(0x80000001) | Out-Null; Start-Sleep -Seconds 50 }"
  keepAwake = spawn('powershell', ['-NoProfile', '-NonInteractive', '-Command', ps], { stdio: 'ignore', windowsHide: true })
  keepAwake.on('error', () => { keepAwake = null })
}

const child = spawn('pnpm', ['exec', 'playwright', ...args], {
  cwd: root,
  env,
  stdio: 'inherit',
  shell: true,
})
child.on('exit', (code) => {
  keepAwake?.kill()
  process.exit(code ?? 1)
})
