#!/usr/bin/env node
/**
 * v1360: run the full gate in parts, with a rest between parts so the test database recovers (owner, 2026-12-12).
 * A three-browser gate is 10–14 h of continuous traffic; on the current compute size the test database fell behind
 * and never recovered, so the results measured the database rather than the app (QA report §11.15).
 *
 *   node e2e/run-parts.mjs [--skip-build] [--rest <minutes>] [--from <part>] [--only <part,part>]
 *
 * Each part is a normal `node e2e/run.mjs gate` run limited to some projects (their setup projects run too), with its
 * own run id `<start>-<part>` and its own readiness report. Before each part after the first: rest, then wait until
 * the database answers a small read quickly five times in a row (up to 60 min; the part runs anyway after that).
 */
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(__dirname, '..')

export const PARTS = [
  { name: 'crawl-chromium', projects: ['crawl-chromium', 'tenant-isolation'] },
  { name: 'crawl-firefox', projects: ['crawl-firefox'] },
  { name: 'crawl-edge', projects: ['crawl-edge'] },
  {
    name: 'case-studies',
    projects: [
      'platform-chromium', 'platform-firefox', 'platform-edge',
      'platform-gate-chromium', 'platform-gate-firefox', 'platform-gate-edge',
      'planner-chromium', 'planner-firefox', 'planner-edge',
    ],
  },
  { name: 'scenarios', projects: ['scenarios-chromium', 'scenarios-firefox', 'scenarios-edge'] },
  { name: 'robustness', projects: ['robustness-chromium', 'robustness-firefox', 'robustness-edge'] },
]

const argv = process.argv.slice(2)
const opt = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined }
const skipBuild = argv.includes('--skip-build')
const restMin = Number(opt('--rest') ?? 30)
const only = opt('--only')?.split(',').map((s) => s.trim()).filter(Boolean)
const from = opt('--from')

let parts = PARTS
if (from) parts = parts.slice(Math.max(0, parts.findIndex((p) => p.name === from)))
if (only) parts = parts.filter((p) => only.includes(p.name))
if (!parts.length) { console.error(`No parts selected. Parts: ${PARTS.map((p) => p.name).join(', ')}`); process.exit(1) }

/** Supabase URL + service key from e2e/.env.local (or the environment); values are never printed. */
function dbConfig() {
  const env = { ...process.env }
  const file = path.join(__dirname, '.env.local')
  if (fs.existsSync(file)) {
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/)
      if (m && !env[m[1]]) env[m[1]] = m[2].replace(/^['"]|['"]$/g, '')
    }
  }
  return { url: env.E2E_SUPABASE_URL, key: env.E2E_SUPABASE_SERVICE_ROLE_KEY }
}

const log = (msg) => console.log(`[run-parts ${new Date().toISOString()}] ${msg}`)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** One small read; returns its time in ms, or Infinity on an error or a non-200 answer. */
async function probe({ url, key }) {
  const t = Date.now()
  try {
    const res = await fetch(`${url}/rest/v1/site_content?select=content_key&limit=1`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(20_000),
    })
    await res.arrayBuffer()
    return res.status === 200 ? Date.now() - t : Infinity
  } catch {
    return Infinity
  }
}

/** Wait until five small reads in a row each answer within 1.5 s (up to 60 min). */
async function waitForDatabase() {
  const cfg = dbConfig()
  if (!cfg.url || !cfg.key) { log('no E2E_SUPABASE_URL / service key: database check skipped'); return true }
  const until = Date.now() + 60 * 60_000
  while (Date.now() < until) {
    const times = []
    await probe(cfg) // warm-up: the first read also opens the connection
    for (let i = 0; i < 5; i += 1) times.push(await probe(cfg))
    const shown = times.map((t) => (Number.isFinite(t) ? `${t} ms` : 'error')).join(', ')
    if (times.every((t) => t < 1_500)) { log(`database ready (${shown})`); return true }
    log(`database still slow (${shown}); checking again in 2 min`)
    await sleep(2 * 60_000)
  }
  log('database still slow after 60 min; running the part anyway')
  return false
}

function runPart(part, runId, build) {
  return new Promise((resolve) => {
    const args = [path.join(__dirname, 'run.mjs'), 'gate', ...(build ? [] : ['--skip-build']), ...part.projects.map((p) => `--project=${p}`)]
    const child = spawn(process.execPath, args, { cwd: root, env: { ...process.env, E2E_RUN_ID: runId }, stdio: 'inherit' })
    child.on('exit', (code) => resolve(code ?? 1))
    child.on('error', () => resolve(1))
  })
}

// Keep Windows awake for the whole run, rests included (run.mjs only covers its own part). No power setting changes.
let keepAwake = null
if (process.platform === 'win32') {
  const ps = "Add-Type -Name P -Namespace W -MemberDefinition '[DllImport(\"kernel32.dll\")] public static extern uint SetThreadExecutionState(uint f);'; while ($true) { [W.P]::SetThreadExecutionState(0x80000001) | Out-Null; Start-Sleep -Seconds 50 }"
  keepAwake = spawn('powershell', ['-NoProfile', '-NonInteractive', '-Command', ps], { stdio: 'ignore', windowsHide: true })
  keepAwake.on('error', () => { keepAwake = null })
  process.on('exit', () => keepAwake?.kill())
}

const base = new Date().toISOString().replace(/[:.]/g, '-')
const results = []
log(`parts: ${parts.map((p) => p.name).join(', ')}; rest ${restMin} min between parts; base run id ${base}`)
for (const [i, part] of parts.entries()) {
  if (i > 0) {
    log(`resting ${restMin} min before "${part.name}"`)
    await sleep(restMin * 60_000)
  }
  const dbReady = await waitForDatabase()
  const runId = `${base}-${part.name}`
  const started = Date.now()
  log(`part ${i + 1}/${parts.length} "${part.name}" (run ${runId})`)
  const code = await runPart(part, runId, i === 0 && !skipBuild)
  const minutes = Math.round((Date.now() - started) / 60_000)
  results.push({ part: part.name, runId, exitCode: code, minutes, dbReadyAtStart: dbReady })
  log(`part "${part.name}" finished: exit ${code}, ${minutes} min`)
}

const summaryFile = path.join(root, 'test-results', 'prod-gate', `${base}-parts.json`)
fs.mkdirSync(path.dirname(summaryFile), { recursive: true })
fs.writeFileSync(summaryFile, JSON.stringify(results, null, 2), 'utf8')
log(`summary: ${path.relative(root, summaryFile)}`)
for (const r of results) log(`  ${r.part}: exit ${r.exitCode}, ${r.minutes} min, database ready at start: ${r.dbReadyAtStart}`)
