export function requireEnv(name) {
  const v = process.env[name]
  if (!v) throw new Error(`Missing required env ${name}`)
  return v
}

export function optionalEnv(name, fallback = '') {
  return process.env[name] || fallback
}

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// v1360 S1: without E2E_<X>_USER / _PASSWORD, each sign-in falls back to its provisioned test user
// (e2e/setup/personas.js; passwords in the git-ignored e2e/.auth/personas.json written by provisioning).
const PERSONA_FOR = {
  E2E_PLATFORM: 'e2e.pm@company.example',
  E2E_APPROVER: 'e2e.sponsor@company.example',
  E2E_SIM: 'e2e.learner@company.example',
  E2E_PLANNER: 'e2e.planner@company.example',
}
const PASSWORDS_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.auth', 'personas.json')

/** { email, password } for a sign-in, read at test time (provisioning may have just written the passwords). */
export function credentials(prefix) {
  const email = process.env[`${prefix}_USER`]
  const password = process.env[`${prefix}_PASSWORD`]
  if (email && password) return { email, password }
  const fallback = PERSONA_FOR[prefix]
  if (!fallback || !fs.existsSync(PASSWORDS_FILE)) return { email: null, password: null }
  const saved = JSON.parse(fs.readFileSync(PASSWORDS_FILE, 'utf8'))
  return saved[fallback] ? { email: fallback, password: saved[fallback] } : { email: null, password: null }
}

export function hasCredentials(prefix) {
  const { email, password } = credentials(prefix)
  return Boolean(email && password)
}

export function skipWithoutCredentials(test, prefix, label) {
  test.skip(!hasCredentials(prefix), `Set ${prefix}_USER and ${prefix}_PASSWORD to run ${label}`)
}

/** Login path defaults */
export const LOGIN_PATHS = {
  platform: optionalEnv('E2E_PLATFORM_LOGIN_PATH', '/platform/login'),
  simulator: optionalEnv('E2E_SIMULATOR_LOGIN_PATH', '/simulator/login'),
  planner: optionalEnv('E2E_PLANNER_LOGIN_PATH', '/login'),
}
