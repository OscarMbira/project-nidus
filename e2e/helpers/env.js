export function requireEnv(name) {
  const v = process.env[name]
  if (!v) throw new Error(`Missing required env ${name}`)
  return v
}

export function optionalEnv(name, fallback = '') {
  return process.env[name] || fallback
}

export function hasCredentials(prefix) {
  return Boolean(process.env[`${prefix}_USER`] && process.env[`${prefix}_PASSWORD`])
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
