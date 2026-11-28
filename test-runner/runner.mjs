#!/usr/bin/env node
/**
 * PMIS Testing Centre test runner (v1357).
 * Usage:
 *   node test-runner/runner.mjs --spec e2e/case-studies/CS-01-project-setup.spec.js
 *   node test-runner/runner.mjs --run <automation_key>
 *   node test-runner/runner.mjs --list
 */
import '../e2e/load-env.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { runPlaywrightSpec } from './playwright-adapter.mjs'
import { parsePlaywrightResults } from './result-parser.mjs'
import { copyEvidenceLocal, uploadEvidenceIfConfigured } from './evidence-uploader.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(__dirname, '..')

const ALLOWED_PREFIXES = ['e2e/', 'e2e\\']

const KNOWN = {
  'e2e-cs01-project-setup': 'e2e/case-studies/CS-01-project-setup.spec.js',
  'e2e-cs02-risk-lifecycle': 'e2e/case-studies/CS-02-risk-lifecycle.spec.js',
  'e2e-cs03-change-control': 'e2e/case-studies/CS-03-change-control.spec.js',
  'e2e-cs04-schedule-task': 'e2e/case-studies/CS-04-schedule-task.spec.js',
  'e2e-cs05-parity-performance-gate': 'e2e/case-studies/CS-05-parity-performance-gate.spec.js',
  'e2e-cs-ind-fin': 'e2e/case-studies/industry/CS-IND-FIN.spec.js',
  'e2e-cs-ind-ict': 'e2e/case-studies/industry/CS-IND-ICT.spec.js',
  'e2e-cs-ind-con': 'e2e/case-studies/industry/CS-IND-CON.spec.js',
  'e2e-cs-ind-composite-fin-ict': 'e2e/case-studies/industry/CS-IND-COMPOSITE-FIN-ICT.spec.js',
  'e2e-pr-smoke': 'e2e/smoke/pr-smoke.spec.js',
  'e2e-planner-smoke': 'e2e/smoke/planner-smoke.spec.js',
}

function usage() {
  console.log(`Usage:
  node test-runner/runner.mjs --list
  node test-runner/runner.mjs --spec <path-under-e2e/>
  node test-runner/runner.mjs --run <automation_key>
`)
}

function assertAllowed(specPath) {
  const norm = specPath.replace(/\\/g, '/')
  if (!ALLOWED_PREFIXES.some((p) => norm.startsWith(p.replace(/\\/g, '/')))) {
    throw new Error(`Spec path not in whitelist (e2e/ only): ${specPath}`)
  }
  const abs = path.join(root, norm)
  if (!abs.startsWith(root)) throw new Error('Path escape blocked')
  if (!fs.existsSync(abs)) throw new Error(`Spec not found: ${norm}`)
  return norm
}

async function main() {
  const args = process.argv.slice(2)
  if (args.includes('--list') || args.length === 0) {
    console.log('Known automation keys:')
    for (const [k, v] of Object.entries(KNOWN)) console.log(`  ${k} -> ${v}`)
    return
  }

  let spec = null
  const specIdx = args.indexOf('--spec')
  const runIdx = args.indexOf('--run')
  if (specIdx >= 0) spec = args[specIdx + 1]
  if (runIdx >= 0) {
    const key = args[runIdx + 1]
    spec = KNOWN[key]
    if (!spec) throw new Error(`Unknown automation key: ${key}`)
  }
  if (!spec) {
    usage()
    process.exit(1)
  }

  const safeSpec = assertAllowed(spec)
  const runId = process.env.E2E_RUN_ID || new Date().toISOString().replace(/[:.]/g, '-')
  process.env.E2E_RUN_ID = runId

  console.log(`test-runner: starting ${safeSpec} (runId=${runId})`)
  const result = await runPlaywrightSpec({ specPath: safeSpec, cwd: root })
  const summary = parsePlaywrightResults(result.resultsJson)
  const outDir = path.join(root, 'test-results', 'prod-gate', runId)
  fs.mkdirSync(outDir, { recursive: true })
  fs.writeFileSync(path.join(outDir, 'runner-summary.json'), JSON.stringify({ result: { exitCode: result.exitCode, durationMs: result.durationMs }, summary }, null, 2))
  fs.writeFileSync(path.join(outDir, 'runner-stdout.txt'), result.stdout)
  fs.writeFileSync(path.join(outDir, 'runner-stderr.txt'), result.stderr)

  const copied = copyEvidenceLocal({ runId })
  const upload = await uploadEvidenceIfConfigured(copied, runId)
  console.log(JSON.stringify({ exitCode: result.exitCode, summary, copied, upload }, null, 2))
  process.exit(result.exitCode)
}

main().catch((err) => {
  console.error('test-runner error:', err.message || err)
  process.exit(1)
})
