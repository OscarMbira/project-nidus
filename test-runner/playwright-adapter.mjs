/**
 * Playwright adapter — spawn pnpm exec playwright test and capture JSON + artifacts.
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

/**
 * @param {object} opts
 * @param {string} opts.specPath relative path under repo root (must be under e2e/)
 * @param {string} [opts.cwd]
 * @param {string} [opts.project] Playwright project name
 * @param {number} [opts.timeoutMs]
 * @returns {Promise<{ exitCode: number, stdout: string, stderr: string, resultsJson: object|null, durationMs: number }>}
 */
export function runPlaywrightSpec({
  specPath,
  cwd = process.cwd(),
  project,
  timeoutMs = 15 * 60 * 1000,
}) {
  const resultsPath = path.join(cwd, 'test-results', 'playwright-results.json')
  fs.mkdirSync(path.dirname(resultsPath), { recursive: true })

  const args = [
    'exec',
    'playwright',
    'test',
    specPath,
    '--config=e2e/playwright.config.js',
    `--reporter=json`,
  ]
  if (project) args.push(`--project=${project}`)

  const started = Date.now()
  return new Promise((resolve) => {
    const child = spawn('pnpm', args, {
      cwd,
      env: { ...process.env },
      shell: true,
      windowsHide: true,
    })

    let stdout = ''
    let stderr = ''
    const timer = setTimeout(() => {
      child.kill('SIGTERM')
      stderr += `\n[runner] killed after ${timeoutMs}ms\n`
    }, timeoutMs)

    child.stdout.on('data', (d) => {
      stdout += d.toString()
    })
    child.stderr.on('data', (d) => {
      stderr += d.toString()
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      let resultsJson = null
      try {
        if (fs.existsSync(resultsPath)) {
          resultsJson = JSON.parse(fs.readFileSync(resultsPath, 'utf8'))
        }
      } catch {
        resultsJson = null
      }
      resolve({
        exitCode: code ?? 1,
        stdout: maskSecrets(stdout),
        stderr: maskSecrets(stderr),
        resultsJson,
        durationMs: Date.now() - started,
      })
    })
  })
}

function maskSecrets(text) {
  let out = String(text || '')
  for (const key of [
    'E2E_PLATFORM_PASSWORD',
    'E2E_SIM_PASSWORD',
    'E2E_APPROVER_PASSWORD',
    'E2E_PLANNER_PASSWORD',
  ]) {
    const val = process.env[key]
    if (val) out = out.split(val).join('***')
  }
  return out
}
