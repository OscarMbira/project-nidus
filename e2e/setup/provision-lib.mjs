/**
 * Provisioning of the gate's test organisation and users (v1360 S1, gap G4). Idempotent: run it every time.
 *
 * Every step goes through the same server pieces the app uses:
 *   - sign-ins: Supabase Auth (admin API, email confirmed) — the only step a person cannot do in the app
 *   - profiles: public.get_or_create_user, called as the person (as the sign-up page does)
 *   - the organisation: created by the owner in the real registration wizard (browser, e2e/setup/provision.setup.js)
 *   - members: an organisation invitation inserted as the owner (under RLS, as the Invite screen does), accepted
 *     through the accept-invitation edge function (as the accept page does)
 * The service key is used only to create sign-ins, look records up, flag the organisation (SQL v1613) and reset it.
 * Passwords live in e2e/.auth/personas.json and the result in e2e/.auth/provision.json (both git-ignored).
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import '../load-env.mjs'
import { PERSONAS } from './personas.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
export const AUTH_DIR = path.join(__dirname, '..', '.auth')
export const PASSWORDS_FILE = path.join(AUTH_DIR, 'personas.json')
export const STATE_FILE = path.join(AUTH_DIR, 'provision.json')

/** The public (anon) key: E2E_SUPABASE_ANON_KEY, else the apps' own VITE_SUPABASE_ANON_KEY from the root .env. */
function readAnonKey() {
  if (process.env.E2E_SUPABASE_ANON_KEY) return process.env.E2E_SUPABASE_ANON_KEY
  const file = path.join(__dirname, '..', '..', '.env')
  if (!fs.existsSync(file)) return ''
  const m = fs.readFileSync(file, 'utf8').match(/^VITE_SUPABASE_ANON_KEY=(.*)$/m)
  return m ? m[1].trim().replace(/^['"]|['"]$/g, '') : ''
}

export function config() {
  const url = (process.env.E2E_SUPABASE_URL || '').replace(/\/$/, '')
  const serviceKey = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY || ''
  const anonKey = readAnonKey()
  const missing = [!url && 'E2E_SUPABASE_URL', !serviceKey && 'E2E_SUPABASE_SERVICE_ROLE_KEY', !anonKey && 'E2E_SUPABASE_ANON_KEY (or VITE_SUPABASE_ANON_KEY in .env)'].filter(Boolean)
  if (missing.length) throw new Error(`Provisioning needs ${missing.join(', ')} in e2e/.env.local`)
  return { url, serviceKey, anonKey }
}

/** A strong password per test user, generated once and kept (git-ignored). */
export function loadPasswords(personas = PERSONAS, file = PASSWORDS_FILE) {
  const saved = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {}
  let changed = false
  for (const p of Object.values(personas)) {
    if (!saved[p.email]) {
      saved[p.email] = `E2e-${crypto.randomBytes(18).toString('base64url')}-9a`
      changed = true
    }
  }
  if (changed) {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, JSON.stringify(saved, null, 2), { encoding: 'utf8', mode: 0o600 })
  }
  return saved
}

export async function call(cfg, pathname, { method = 'GET', token, body, apikey, prefer, retries = 8 } = {}) {
  const key = apikey || cfg.serviceKey
  let lastErr = null
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const res = await fetch(`${cfg.url}${pathname}`, {
        method,
        headers: {
          apikey: key,
          Authorization: `Bearer ${token || key}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...(prefer ? { Prefer: prefer } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      const text = await res.text()
      let data = null
      try { data = text ? JSON.parse(text) : null } catch { data = text }
      if (!res.ok) {
        const msg = (data && (data.message || data.msg || data.error_description || data.error)) || text || res.statusText
        const err = new Error(`${method} ${pathname.split('?')[0]} → ${res.status}: ${msg}`)
        err.status = res.status
        err.data = data
        const retryable =
          [429, 502, 503, 504].includes(res.status) ||
          (res.status === 500 && /statement timeout|canceling statement|PGRST002|schema cache|upstream/i.test(String(msg))) ||
          /schema cache|Could not query the database/i.test(String(msg))
        // Upstream / rate-limit / statement-timeout / schema-cache blips after a long crawl — wait and retry.
        if (retryable && attempt < retries) {
          const waitMs = /schema cache/i.test(String(msg))
            ? Math.min(90_000, 10_000 * (attempt + 1))
            : Math.min(45_000, 3_000 * 2 ** attempt)
          await new Promise((r) => setTimeout(r, waitMs))
          lastErr = err
          continue
        }
        throw err
      }
      return data
    } catch (err) {
      const status = err?.status
      const retryableStatus = status == null || [429, 500, 502, 503, 504].includes(status)
      if (status && !retryableStatus) throw err
      if (attempt >= retries) throw lastErr || err
      lastErr = err
      await new Promise((r) => setTimeout(r, Math.min(45_000, 3_000 * 2 ** attempt)))
    }
  }
  throw lastErr || new Error(`${method} ${pathname} failed after retries`)
}

export async function findAuthUser(cfg, email) {
  for (let page = 1; page <= 50; page += 1) {
    const data = await call(cfg, `/auth/v1/admin/users?page=${page}&per_page=500`)
    const users = data?.users || []
    const hit = users.find((u) => String(u.email).toLowerCase() === email.toLowerCase())
    if (hit) return hit
    if (users.length < 500) return null
  }
  return null
}

/** Create the sign-in (email confirmed) or reset its password to the saved one. */
export async function ensureAuthUser(cfg, persona, password) {
  const existing = await findAuthUser(cfg, persona.email)
  if (existing) {
    await call(cfg, `/auth/v1/admin/users/${existing.id}`, { method: 'PUT', body: { password, email_confirm: true } })
    return existing.id
  }
  const created = await call(cfg, '/auth/v1/admin/users', {
    method: 'POST',
    body: { email: persona.email, password, email_confirm: true, user_metadata: { full_name: persona.fullName } },
  })
  return created.id
}

export async function signIn(cfg, email, password) {
  const data = await call(cfg, '/auth/v1/token?grant_type=password', { method: 'POST', apikey: cfg.anonKey, token: cfg.anonKey, body: { email, password } })
  return { token: data.access_token, authUserId: data.user?.id }
}

/** The person's profile row, created as the sign-up page does. */
export async function ensureUserRow(cfg, session, persona) {
  const rows = await call(cfg, '/rest/v1/rpc/get_or_create_user', {
    method: 'POST', apikey: cfg.anonKey, token: session.token,
    body: { p_auth_user_id: session.authUserId, p_email: persona.email, p_full_name: persona.fullName, p_first_name: null, p_last_name: null, p_is_verified: true },
  })
  const row = Array.isArray(rows) ? rows[0] : rows
  if (!row?.user_id) throw new Error(`No profile returned for ${persona.email}`)
  return row.user_id
}

export async function findOwnedOrganisation(cfg, userId) {
  const rows = await call(cfg, `/rest/v1/accounts?owner_user_id=eq.${userId}&is_deleted=eq.false&select=id,account_name,is_e2e_test,product_edition&order=created_at.asc&limit=1`)
  return rows?.[0] || null
}

export async function isAcceptedMember(cfg, accountId, email) {
  const rows = await call(cfg, `/rest/v1/organisation_invitations?organisation_id=eq.${accountId}&invited_email=eq.${encodeURIComponent(email)}&invitation_status=eq.accepted&select=id&limit=1`)
  return Array.isArray(rows) && rows.length > 0
}

/** The owner invites the person (same row as the Invite screen writes); the invitation is accepted as on the accept page. */
export async function inviteAndAccept(cfg, { ownerSession, ownerUserId, accountId, persona, password }) {
  const roles = await call(cfg, `/rest/v1/roles?role_name=eq.${persona.role}&is_active=eq.true&select=id,role_name&limit=1`)
  if (!roles?.[0]) throw new Error(`Role ${persona.role} not found`)
  // Cancel this person's earlier pending invitations so the new one is the only open one.
  await call(cfg, `/rest/v1/organisation_invitations?organisation_id=eq.${accountId}&invited_email=eq.${encodeURIComponent(persona.email)}&invitation_status=eq.pending`, {
    method: 'PATCH', body: { invitation_status: 'cancelled' }, prefer: 'return=minimal',
  }).catch(() => {})
  const invitationToken = crypto.randomBytes(32).toString('hex')
  await call(cfg, '/rest/v1/organisation_invitations', {
    method: 'POST', apikey: cfg.anonKey, token: ownerSession.token, prefer: 'return=minimal',
    body: {
      organisation_id: accountId,
      invited_email: persona.email,
      role_id: roles[0].id,
      role_name: persona.role,
      invited_by_user_id: ownerUserId,
      invitation_token: invitationToken,
      invitation_message: `Dear ${persona.fullName}, you are invited to join the test organisation.`,
      invitation_expires_at: new Date(Date.now() + 7 * 86400000).toISOString(),
      invitation_status: 'pending',
    },
  })
  const res = await fetch(`${cfg.url}/functions/v1/accept-invitation`, {
    method: 'POST',
    headers: { apikey: cfg.anonKey, Authorization: `Bearer ${cfg.anonKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ invitation_token: invitationToken, email: persona.email, password }),
  })
  const out = await res.json().catch(() => ({}))
  if (!res.ok || out.success === false) throw new Error(`Accepting the invitation for ${persona.email} failed (${res.status}): ${out.error || 'no detail'}`)
}

export async function flagOrganisation(cfg, accountId) {
  return call(cfg, '/rest/v1/rpc/e2e_flag_test_organisation', { method: 'POST', body: { p_account_id: accountId, p_flag: true } })
}

/** The organisation a person owns, flagged as a test organisation (email suppression, SQL v1613); null if none. */
export async function ensureFlaggedWorkspace(cfg, userId) {
  const own = await findOwnedOrganisation(cfg, userId)
  if (own && !own.is_e2e_test) await flagOrganisation(cfg, own.id)
  return own
}

/** Delete the test organisation's project data (SQL v1613), in time-limited calls until done. */
export async function resetOrganisation(cfg, accountId, { maxCalls = 120, log = () => {} } = {}) {
  let deleted = 0
  let consecutiveTimeouts = 0
  let lastLeft = null
  let stuckAtSameLeft = 0
  const started = Date.now()
  const wallBudgetMs = Number(process.env.E2E_RESET_WALL_MS || 8 * 60_000) // don't burn the whole provision timeout on reset
  for (let i = 0; i < maxCalls; i += 1) {
    if (Date.now() - started > wallBudgetMs) {
      log(`reset: wall budget reached (deleted ${deleted}); continuing so the gate can run`)
      return { deleted, calls: i, incomplete: true }
    }
    let out
    try {
      // Smaller budget + few retries: a stressed DB after a long crawl must not burn 10+ minutes retrying one chunk.
      out = await call(cfg, '/rest/v1/rpc/e2e_reset_test_organisation', {
        method: 'POST',
        body: { p_account_id: accountId, p_budget_ms: 3000 },
        retries: 1,
      })
      consecutiveTimeouts = 0
    } catch (err) {
      if (/statement timeout|canceling statement|50[234]/i.test(String(err.message || err))) {
        consecutiveTimeouts += 1
        log(`reset: timeout (${consecutiveTimeouts}), cooling down`)
        await new Promise((r) => setTimeout(r, Math.min(60_000, 12_000 * consecutiveTimeouts)))
        if (consecutiveTimeouts >= 2) {
          log(`reset: incomplete after timeouts (deleted ${deleted} row(s)); continuing so the gate can run`)
          return { deleted, calls: i + 1, incomplete: true }
        }
        continue
      }
      throw err
    }
    deleted += Number(out?.deleted || 0)
    if (out?.done) return { deleted, calls: i + 1 }
    if (out?.stalled) {
      // Immutable saved analyses (QRA) or similar can block delete; continue so the gate still runs.
      log(`reset: stalled (${JSON.stringify(out.errors)}); continuing with remaining data`)
      return { deleted, calls: i + 1, incomplete: true, stalled: true, errors: out.errors }
    }
    const left = out?.tables_left
    if (left === lastLeft) stuckAtSameLeft += 1
    else stuckAtSameLeft = 0
    lastLeft = left
    log(`reset: ${left} table(s) left`)
    if (stuckAtSameLeft >= 6) {
      log(`reset: stuck at ${left} table(s); continuing with remaining data`)
      return { deleted, calls: i + 1, incomplete: true }
    }
  }
  // Oscillating tables_left (FK / concurrent noise) can burn maxCalls without a stable "stuck" count.
  // Same soft-continue as stall/timeout so provision and the gate can still run.
  log(`reset: incomplete after ${maxCalls} calls (deleted ${deleted} row(s), last tables_left=${lastLeft}); continuing so the gate can run`)
  return { deleted, calls: maxCalls, incomplete: true }
}

export const BASELINE_PROJECT = 'Example Baseline Project'

/** Team on the baseline project: persona → project role. Finance works inside projects (v1360 F34, SQL v1677). */
export const BASELINE_TEAM = { pm: 'project_manager', sponsor: 'project_sponsor', member: 'pm_team_member', finance: 'finance_billing' }
/** The same people as project members: persona → project_roles template. */
export const BASELINE_MEMBERSHIP = { pm: 'project_manager', sponsor: 'project_sponsor', member: 'team_member', finance: 'finance_billing' }

/**
 * After each reset the owner creates the baseline project the crawler needs, so project-scoped roles (Project
 * Manager, Team Member) have a sidebar: inserted as the owner with the fields the Create Project wizard saves
 * (same table, same RLS), authorised through authorise_project (which runs validate_project_readiness), and the team
 * added to it. The wizard screens themselves are tested step by step in PS-01.
 */
export async function ensureBaselineProject(cfg, { owner, people, accountId, log = console.log }) {
  const asOwner = { apikey: cfg.anonKey, token: owner.session.token }
  const existing = await call(cfg, `/rest/v1/projects?account_id=eq.${accountId}&project_name=eq.${encodeURIComponent(BASELINE_PROJECT)}&is_deleted=eq.false&select=id,intake_status&limit=1`)
  let project = existing?.[0]
  if (!project) {
    const [types, statuses, methods] = await Promise.all([
      call(cfg, '/rest/v1/project_types?is_active=eq.true&is_deleted=eq.false&select=id,type_name&order=type_name&limit=1'),
      call(cfg, '/rest/v1/project_statuses?is_active=eq.true&is_deleted=eq.false&select=id,status_name,status_code&order=status_name'),
      call(cfg, '/rest/v1/delivery_methodology_options?select=code&order=display_order&limit=1'),
    ])
    const status = statuses.find((s) => /active|in.?progress/i.test(`${s.status_code} ${s.status_name}`)) || statuses[0]
    const start = new Date()
    const end = new Date(Date.now() + 180 * 86400000)
    const rows = await call(cfg, '/rest/v1/projects', {
      method: 'POST', ...asOwner, prefer: 'return=representation',
      body: {
        account_id: accountId,
        project_name: BASELINE_PROJECT,
        project_description: 'Baseline project for the automated production-readiness gate (v1360). Recreated on every run.',
        project_code: `PRJ-${Date.now().toString().slice(-6)}`,
        project_type_id: types?.[0]?.id ?? null,
        status_id: status?.id ?? null,
        planned_start_date: start.toISOString().slice(0, 10),
        planned_end_date: end.toISOString().slice(0, 10),
        owner_user_id: owner.userId,
        created_by: owner.userId,
        created_by_user_id: owner.userId,
        intake_status: 'draft',
        executive_user_id: people.sponsor.userId,
        board_required: false,
        business_objective: 'Prove the platform end to end before release.',
        strategic_alignment: 'Operational excellence',
        expected_benefits_summary: 'Release with confidence; fewer production defects.',
        benefit_owner_user_id: owner.userId,
        delivery_methodology: methods?.[0]?.code ?? 'hybrid',
        lifecycle_template: 'Standard',
        stage_model: 'fixed',
        tolerance_time_days: '10',
        tolerance_cost_percentage: '5',
        budget_currency: 'GBP',
        budget_type: 'opex',
        budget_amount: 100000,
        funding_source: 'Operating budget',
        budget_approval_status: 'approved',
        initial_risk_rating: 'low',
        complexity_rating: 'low',
        mandate_status: 'approved',
        business_case_status: 'approved',
        brief_status: 'approved',
        pid_status: 'approved',
        benefits_review_plan_status: 'approved',
        funding_approval_status: 'approved',
      },
    })
    project = rows[0]
  }
  if (project.intake_status !== 'authorised') {
    const out = await call(cfg, '/rest/v1/rpc/authorise_project', { method: 'POST', ...asOwner, body: { p_project_id: project.id } })
    if (!out?.success) throw new Error(`Authorising the baseline project failed: ${out?.error || JSON.stringify(out)}`)
  }
  for (const [key, roleName] of Object.entries(BASELINE_TEAM)) {
    const roles = await call(cfg, `/rest/v1/roles?role_name=eq.${roleName}&is_active=eq.true&select=id&limit=1`)
    const have = await call(cfg, `/rest/v1/user_roles?user_id=eq.${people[key].userId}&project_id=eq.${project.id}&role_id=eq.${roles[0].id}&is_active=eq.true&select=id&limit=1`)
    if (have?.length) continue
    await call(cfg, '/rest/v1/user_roles', {
      method: 'POST', ...asOwner, prefer: 'return=minimal',
      body: { user_id: people[key].userId, role_id: roles[0].id, project_id: project.id, is_active: true, assigned_by: owner.userId },
    })
  }
  // The app lists a person's projects from project_memberships (+ projects.project_manager_user_id), as saved by
  // Assign Project Manager and Add Team Member (managerAssignmentService / projectMembershipService).
  try {
    await call(cfg, `/rest/v1/projects?id=eq.${project.id}`, {
      method: 'PATCH', ...asOwner, prefer: 'return=minimal',
      body: { project_manager_user_id: people.pm.userId, updated_at: new Date().toISOString() },
      retries: 4,
    })
  } catch (e) {
    // After a heavy crawl the projects table can statement-timeout; if the baseline already exists, continue.
    if (!/statement timeout|canceling statement|50[234]/i.test(String(e.message || e))) throw e
    log(`baseline: PATCH projects timed out; reusing existing project ${project.id}`)
  }
  for (const [key, roleName] of Object.entries(BASELINE_MEMBERSHIP)) {
    const tpl = await call(cfg, `/rest/v1/project_roles?role_name=eq.${roleName}&is_template=eq.true&project_id=is.null&is_active=eq.true&select=id&limit=1`)
    if (!tpl?.[0] && key === 'finance') {
      // The Finance / Billing template arrives with SQL v1677; PS01-22b reports the gap meanwhile.
      log('baseline: project role template "finance_billing" missing (run SQL v1677); finance not added as a member')
      continue
    }
    if (!tpl?.[0]) throw new Error(`Project role template "${roleName}" not found`)
    const have = await call(cfg, `/rest/v1/project_memberships?project_id=eq.${project.id}&user_id=eq.${people[key].userId}&select=id&limit=1`)
    const body = { project_role_id: tpl[0].id, invitation_status: 'accepted', is_active: true }
    const write = (auth) => (have?.length
      ? call(cfg, `/rest/v1/project_memberships?id=eq.${have[0].id}`, { method: 'PATCH', ...auth, prefer: 'return=minimal', body })
      : call(cfg, '/rest/v1/project_memberships', {
        method: 'POST', ...auth, prefer: 'return=minimal',
        body: { ...body, project_id: project.id, user_id: people[key].userId, accepted_at: new Date().toISOString() },
      }))
    try {
      await write(asOwner)
    } catch (e) {
      // F11 (v1360): the owner's own membership write fails with an RLS policy loop. Setup data still has to exist
      // for the crawl, so it is written with the service key and the finding is logged on every run until fixed.
      if (/infinite recursion/i.test(e.message)) {
        log(`FINDING F11: owner cannot add a project member (${e.message}); written by setup instead`)
        await write({})
        continue
      }
      if (/statement timeout|canceling statement|50[234]/i.test(String(e.message || e))) {
        log(`baseline: membership write for ${key} timed out; continuing`)
        continue
      }
      throw e
    }
  }
  return project.id
}

/**
 * Sign-ins, profiles, flag, members, reset. Returns { accountId, needsOnboarding, personas }; when the owner has
 * no organisation yet, needsOnboarding is true and the browser setup creates it, then calls this again.
 */
export async function provision({
  reset = process.env.E2E_SKIP_RESET !== '1',
  log = console.log,
  personas = PERSONAS,
} = {}) {
  const cfg = config()
  const passwords = loadPasswords(personas)
  const people = {}
  for (const [key, persona] of Object.entries(personas)) {
    const authUserId = await ensureAuthUser(cfg, persona, passwords[persona.email])
    const session = await signIn(cfg, persona.email, passwords[persona.email])
    const userId = await ensureUserRow(cfg, session, persona)
    people[key] = { email: persona.email, app: persona.app, role: persona.role, authUserId, userId, session }
  }
  log(`sign-ins and profiles ready: ${Object.keys(people).join(', ')}`)

  const owner = people.owner
  const organisation = await findOwnedOrganisation(cfg, owner.userId)
  if (!organisation) {
    log('the owner has no organisation yet — the registration wizard must run (browser)')
    return writeState({ accountId: null, needsOnboarding: true, personas: strip(people) })
  }
  if (!organisation.is_e2e_test) await flagOrganisation(cfg, organisation.id)
  log(`test organisation: ${organisation.account_name} (flagged)`)

  for (const [key, persona] of Object.entries(personas)) {
    if (!persona.role) continue
    if (await isAcceptedMember(cfg, organisation.id, persona.email)) continue
    await inviteAndAccept(cfg, { ownerSession: owner.session, ownerUserId: owner.userId, accountId: organisation.id, persona, password: passwords[persona.email] })
    log(`${key} joined as ${persona.role}`)
  }

  if (reset) {
    const r = await resetOrganisation(cfg, organisation.id, { log })
    log(`reset: ${r.deleted} row(s) deleted`)
  }
  const baselineProjectId = await ensureBaselineProject(cfg, { owner, people, accountId: organisation.id, log })
  log(`baseline project ready: ${BASELINE_PROJECT}`)
  // Simulator users run their own workspace (created in the Simulator's wizard on first sign-in): flag it.
  const workspaces = {}
  for (const [key, persona] of Object.entries(personas)) {
    if (persona.app !== 'simulator') continue
    const own = await ensureFlaggedWorkspace(cfg, people[key].userId)
    workspaces[key] = own?.id || null
    log(own ? `${key} workspace: ${own.account_name} (flagged)` : `${key} has no workspace yet — the Simulator wizard must run (browser)`)
  }
  return writeState({ accountId: organisation.id, accountName: organisation.account_name, needsOnboarding: false, baselineProjectId, workspaces, personas: strip(people) })
}

const strip = (people) => Object.fromEntries(Object.entries(people).map(([k, { session, ...rest }]) => [k, rest]))

function writeState(state) {
  fs.mkdirSync(AUTH_DIR, { recursive: true })
  fs.writeFileSync(STATE_FILE, JSON.stringify({ ...state, at: new Date().toISOString() }, null, 2), 'utf8')
  return state
}

export const readState = () => (fs.existsSync(STATE_FILE) ? JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) : null)
export const passwordFor = (email) => loadPasswords()[email]
