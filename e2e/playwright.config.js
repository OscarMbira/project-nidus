import './load-env.mjs'
import { defineConfig, devices } from '@playwright/test'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { APPS, previewCommand } from './serve-builds.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const gateMode = process.env.E2E_GATE_MODE === 'smoke' ? 'smoke' : 'full'
const isFullGate = gateMode === 'full'
// One run id for the main process and every worker (workers inherit this environment) — v1360 S0.
process.env.E2E_RUN_ID ||= new Date().toISOString().replace(/[:.]/g, '-')
// Production builds by default (D8); E2E_SERVE=dev tests already-running development servers instead.
const serveBuilds = process.env.E2E_SERVE !== 'dev'

const platformUrl = process.env.E2E_PLATFORM_URL || 'http://localhost:5173'
const simulatorUrl = process.env.E2E_SIMULATOR_URL || 'http://localhost:5174'
const plannerUrl = process.env.E2E_PLANNER_URL || 'http://localhost:5176'

/** @param {string} url */
function assertNonProductionUrl(url) {
  try {
    const host = new URL(url).hostname.toLowerCase()
    const blockedExact = new Set(['nidus.app', 'www.nidus.app', 'app.nidus.app'])
    if (blockedExact.has(host) || host.endsWith('.nidus.app')) {
      throw new Error(`Refusing E2E against production-like host: ${host}`)
    }
  } catch (err) {
    if (String(err.message || err).includes('Refusing')) throw err
  }
}

assertNonProductionUrl(platformUrl)
assertNonProductionUrl(simulatorUrl)
assertNonProductionUrl(plannerUrl)

const authDir = path.join(__dirname, '.auth')

// The installed Microsoft Edge (Chromium engine, own browser build).
const EDGE = { ...devices['Desktop Edge'], channel: 'msedge' }

export default defineConfig({
  testDir: __dirname,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: path.join(__dirname, '..', 'playwright-report') }],
    ['json', { outputFile: path.join(__dirname, '..', 'test-results', 'playwright-results.json') }],
    [path.join(__dirname, 'reporters', 'readiness.mjs')],
  ],
  // Serve the built apps; a port already in use (e.g. a dev server) is an error, so timings never come from dev.
  webServer: serveBuilds
    ? Object.keys(APPS).map((name) => ({
        command: previewCommand(name),
        url: APPS[name].url,
        reuseExistingServer: false,
        timeout: 120_000,
        stdout: 'ignore',
        stderr: 'pipe',
      }))
    : undefined,
  outputDir: path.join(__dirname, '..', 'test-results', 'artifacts'),
  use: {
    trace: isFullGate ? 'on' : 'retain-on-failure',
    video: isFullGate ? 'on' : 'retain-on-failure',
    screenshot: 'off',
    // The app's offline cache (PWA service worker) must not serve stale pages between runs.
    serviceWorkers: 'block',
    actionTimeout: 20_000,
    navigationTimeout: 45_000,
  },
  projects: [
    // v1360 S0: the evidence fixture against a local page (no apps). Run with E2E_SERVE=dev.
    // Not part of the production gate (that run already builds/serves real apps).
    ...(!isFullGate
      ? [{ name: 'harness-selftest', testMatch: /__tests__[\\/]harness\.selftest\.spec\.js$/, use: { ...devices['Desktop Chrome'] } }]
      : []),
    // v1360 S1: test sign-ins, the flagged test organisation, members, and a reset of its project data.
    // Needs E2E_SUPABASE_URL / E2E_SUPABASE_SERVICE_ROLE_KEY; every sign-in setup runs after it.
    {
      name: 'setup-provision',
      testMatch: /setup[\/]provision.setup.js$/,
      timeout: 30 * 60_000,
      use: { ...devices['Desktop Chrome'], baseURL: platformUrl },
    },
    // v1360 S2: the crawler visits every sidebar page of each role (both browsers); each role signs in itself
    // (sessions live in sessionStorage, which saved storage state does not carry).
    {
      name: 'crawl-chromium',
      dependencies: ['setup-provision'],
      testMatch: /crawler[\/\\](crawl|admin-crawl)\.spec\.js$/,
      timeout: 4 * 60 * 60_000,
      // Full-gate video/trace:on + hundreds of page visits OOMs / "Invalid string length" on teardown.
      // Screenshots on disk + readiness record remain the evidence for crawls.
      use: {
        ...devices['Desktop Chrome'],
        baseURL: platformUrl,
        video: 'off',
        trace: 'off',
      },
    },
    {
      name: 'crawl-firefox',
      dependencies: ['setup-provision'],
      testMatch: /crawler[\/\\](crawl|admin-crawl)\.spec\.js$/,
      timeout: 4 * 60 * 60_000,
      use: {
        ...devices['Desktop Firefox'],
        baseURL: platformUrl,
        video: 'off',
        trace: 'off',
      },
    },
    // Microsoft Edge (the installed Edge, channel msedge): every browser-twin project also runs in Edge (owner, 2026-12-10).
    {
      name: 'crawl-edge',
      dependencies: ['setup-provision'],
      testMatch: /crawler[\/\\](crawl|admin-crawl)\.spec\.js$/,
      timeout: 4 * 60 * 60_000,
      use: {
        ...EDGE,
        baseURL: platformUrl,
        video: 'off',
        trace: 'off',
      },
    },
    // v1362 stage 5: a user of another organisation must read none of the test organisation's rows (API only).
    {
      name: 'tenant-isolation',
      dependencies: ['setup-provision'],
      testMatch: /security[\/]tenant-isolation.spec.js$/,
    },
    {
      name: 'setup-platform',
      dependencies: ['setup-provision'],
      testMatch: /auth\.setup\.platform\.js/,
      use: { baseURL: platformUrl },
    },
    {
      name: 'setup-simulator',
      dependencies: ['setup-provision'],
      testMatch: /auth\.setup\.simulator\.js/,
      use: { baseURL: simulatorUrl },
    },
    {
      name: 'setup-approver',
      dependencies: ['setup-provision'],
      testMatch: /auth\.setup\.approver\.js/,
      use: { baseURL: platformUrl },
    },
    {
      name: 'setup-planner',
      dependencies: ['setup-provision'],
      testMatch: /auth\.setup\.planner\.js/,
      use: { baseURL: plannerUrl },
    },
    {
      name: 'platform-chromium',
      dependencies: ['setup-platform'],
      // [\/] so Windows backslash paths still match (smoke was "No tests found" otherwise).
      testMatch: /case-studies[\/\\]CS-0[1-4].*|smoke[\/\\]pr-smoke/,
      use: {
        ...devices['Desktop Chrome'],
        baseURL: platformUrl,
        storageState: path.join(authDir, 'platform.json'),
      },
    },
    {
      name: 'platform-firefox',
      dependencies: ['setup-platform'],
      testMatch: /case-studies[\/\\]CS-0[1-4].*|smoke[\/\\]pr-smoke/,
      use: {
        ...devices['Desktop Firefox'],
        baseURL: platformUrl,
        storageState: path.join(authDir, 'platform.json'),
      },
    },
    {
      name: 'platform-edge',
      dependencies: ['setup-platform'],
      testMatch: /case-studies[\/\\]CS-0[1-4].*|smoke[\/\\]pr-smoke/,
      use: {
        ...EDGE,
        baseURL: platformUrl,
        storageState: path.join(authDir, 'platform.json'),
      },
    },
    {
      name: 'platform-gate-chromium',
      dependencies: ['setup-platform', 'setup-simulator', 'setup-approver'],
      testMatch: /CS-05-parity-performance-gate|case-studies[\/\\]industry[\/\\]/,
      use: {
        ...devices['Desktop Chrome'],
        baseURL: platformUrl,
        storageState: path.join(authDir, 'platform.json'),
      },
    },
    {
      name: 'platform-gate-firefox',
      dependencies: ['setup-platform', 'setup-simulator', 'setup-approver'],
      testMatch: /CS-05-parity-performance-gate|case-studies[\/\\]industry[\/\\]/,
      use: {
        ...devices['Desktop Firefox'],
        baseURL: platformUrl,
        storageState: path.join(authDir, 'platform.json'),
      },
    },
    {
      name: 'platform-gate-edge',
      dependencies: ['setup-platform', 'setup-simulator', 'setup-approver'],
      testMatch: /CS-05-parity-performance-gate|case-studies[\/\\]industry[\/\\]/,
      use: {
        ...EDGE,
        baseURL: platformUrl,
        storageState: path.join(authDir, 'platform.json'),
      },
    },
    {
      name: 'scenarios-chromium',
      dependencies: ['setup-platform', 'setup-simulator', 'setup-approver'],
      testMatch: /scenarios[\/\\](PS-0[1-5]|option-b|EW-01|LR-01|BA-01|FC-01|MA-01|PE-01|DR-01|TB-01|AE-01|TS-01).*/,
      timeout: 30 * 60_000,
      use: {
        ...devices['Desktop Chrome'],
        baseURL: platformUrl,
        storageState: path.join(authDir, 'platform.json'),
      },
    },
    {
      name: 'scenarios-firefox',
      dependencies: ['setup-platform', 'setup-simulator', 'setup-approver'],
      testMatch: /scenarios[\/\\](PS-0[1-5]|option-b|EW-01|LR-01|BA-01|FC-01|MA-01|PE-01|DR-01|TB-01|AE-01|TS-01).*/,
      timeout: 30 * 60_000,
      use: {
        ...devices['Desktop Firefox'],
        baseURL: platformUrl,
        storageState: path.join(authDir, 'platform.json'),
      },
    },
    {
      name: 'scenarios-edge',
      dependencies: ['setup-platform', 'setup-simulator', 'setup-approver'],
      testMatch: /scenarios[\/\\](PS-0[1-5]|option-b|EW-01|LR-01|BA-01|FC-01|MA-01|PE-01|DR-01|TB-01|AE-01|TS-01).*/,
      timeout: 30 * 60_000,
      use: {
        ...EDGE,
        baseURL: platformUrl,
        storageState: path.join(authDir, 'platform.json'),
      },
    },
    // v1360 S10 G4: double-click, edit conflict, ended session, access removed mid-form, server errors, API error
    // structure, audit, keyboard-only and phone-width journeys.
    {
      name: 'robustness-chromium',
      dependencies: ['setup-platform'],
      testMatch: /robustness[\/\\].*\.spec\.js$/,
      timeout: 10 * 60_000,
      use: {
        ...devices['Desktop Chrome'],
        baseURL: platformUrl,
        storageState: path.join(authDir, 'platform.json'),
      },
    },
    {
      name: 'robustness-firefox',
      dependencies: ['setup-platform'],
      testMatch: /robustness[\/\\].*\.spec\.js$/,
      timeout: 10 * 60_000,
      use: {
        ...devices['Desktop Firefox'],
        baseURL: platformUrl,
        storageState: path.join(authDir, 'platform.json'),
      },
    },
    {
      name: 'robustness-edge',
      dependencies: ['setup-platform'],
      testMatch: /robustness[\/\\].*\.spec\.js$/,
      timeout: 10 * 60_000,
      use: {
        ...EDGE,
        baseURL: platformUrl,
        storageState: path.join(authDir, 'platform.json'),
      },
    },
    {
      name: 'planner-chromium',
      dependencies: ['setup-planner'],
      testMatch: /planner-smoke/,
      use: {
        ...devices['Desktop Chrome'],
        baseURL: plannerUrl,
        storageState: path.join(authDir, 'planner.json'),
      },
    },
    {
      name: 'planner-firefox',
      dependencies: ['setup-planner'],
      testMatch: /planner-smoke/,
      use: {
        ...devices['Desktop Firefox'],
        baseURL: plannerUrl,
        storageState: path.join(authDir, 'planner.json'),
      },
    },
    {
      name: 'planner-edge',
      dependencies: ['setup-planner'],
      testMatch: /planner-smoke/,
      use: {
        ...EDGE,
        baseURL: plannerUrl,
        storageState: path.join(authDir, 'planner.json'),
      },
    },
  ],
  metadata: { gateMode, platformUrl, simulatorUrl, plannerUrl, serve: serveBuilds ? 'builds' : 'dev' },
})
