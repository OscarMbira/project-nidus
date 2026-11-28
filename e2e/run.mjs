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
  args = args.concat([
    '--project=setup-platform',
    '--project=platform-chromium',
    path.join('e2e', 'smoke', 'pr-smoke.spec.js'),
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

const child = spawn('pnpm', ['exec', 'playwright', ...args], {
  cwd: root,
  env,
  stdio: 'inherit',
  shell: true,
})
child.on('exit', (code) => process.exit(code ?? 1))
