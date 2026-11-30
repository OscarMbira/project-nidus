/**
 * PMO Manager Assignment — projects, programmes, portfolios + concurrent limit (system_settings).
 * Platform (public schema); active count includes Simulator (sim) assignments when sim module loads.
 */

import { platformDb } from './supabase/supabaseClient'

const SETTING_KEY = 'pm_max_concurrent_assignments'

/** Entity listing: non-terminal lifecycle values (aligned with plan). */
const ACTIVE_PROGRAMME_STATUSES = ['planning', 'active', 'on-hold', 'on_hold']
const ACTIVE_PORTFOLIO_STATUSES = ['planning', 'active', 'on-hold', 'on_hold']

const MANAGER_ROLE_NAMES = ['pmo_admin', 'project_manager']

let _pmTemplateRoleId = null

async function getProjectManagerTemplateRoleId() {
  if (_pmTemplateRoleId) return _pmTemplateRoleId
  const { data, error } = await platformDb
    .from('project_roles')
    .select('id')
    .eq('role_name', 'project_manager')
    .eq('is_template', true)
    .is('project_id', null)
    .eq('is_active', true)
    .maybeSingle()
  if (error) throw error
  if (!data?.id) throw new Error('Project Manager role template not found in project_roles')
  _pmTemplateRoleId = data.id
  return _pmTemplateRoleId
}

/** Listing then workload calls this twice per page load — reuse briefly; rare admin edits tolerate staleness. */
let _nonFinalStatusIdsCache = null
let _nonFinalStatusIdsCacheAt = 0
let _nonFinalStatusIdsInflight = null
const NON_FINAL_STATUS_IDS_TTL_MS = 45_000

async function getNonFinalProjectStatusIds() {
  const now = Date.now()
  if (_nonFinalStatusIdsCache && now - _nonFinalStatusIdsCacheAt < NON_FINAL_STATUS_IDS_TTL_MS) {
    return _nonFinalStatusIdsCache
  }
  if (!_nonFinalStatusIdsInflight) {
    _nonFinalStatusIdsInflight = (async () => {
      const { data, error } = await platformDb
        .from('project_statuses')
        .select('id')
        .eq('is_final_status', false)
        .eq('is_deleted', false)
      if (error) throw error
      return (data || []).map((r) => r.id).filter(Boolean)
    })().finally(() => {
      _nonFinalStatusIdsInflight = null
    })
  }
  const ids = await _nonFinalStatusIdsInflight
  _nonFinalStatusIdsCache = ids
  _nonFinalStatusIdsCacheAt = Date.now()
  return ids
}

/**
 * @returns {Promise<number>}
 */
export async function getSystemAssignmentLimit() {
  // v1362: the organisation's own value (account_id set) wins over the platform default (account_id null);
  // row-level security returns only the default and the reader's organisation's row.
  const { data, error } = await platformDb
    .from('system_settings')
    .select('setting_value, account_id')
    .eq('setting_key', SETTING_KEY)
    .eq('is_active', true)
  if (error) throw error
  const rows = data || []
  const own = rows.find((r) => r.account_id)
  const raw = (own || rows.find((r) => !r.account_id))?.setting_value ?? '5'
  const n = parseInt(String(raw), 10)
  return Number.isFinite(n) && n > 0 ? n : 5
}

/**
 * @param {number|string} value
 */
export async function updateSystemAssignmentLimit(value) {
  const n = parseInt(String(value), 10)
  if (!Number.isFinite(n) || n < 1 || n > 999) {
    throw new Error('Limit must be between 1 and 999')
  }
  // v1362: save the organisation's own row; the platform default (account_id null) changes only in the Admin app.
  const { data: rows, error: readError } = await platformDb
    .from('system_settings')
    .select('id, account_id, setting_name, setting_description, setting_value_type, setting_category')
    .eq('setting_key', SETTING_KEY)
  if (readError) throw readError
  const own = (rows || []).find((r) => r.account_id)
  if (own) {
    const { error } = await platformDb
      .from('system_settings')
      .update({ setting_value: String(n), updated_at: new Date().toISOString() })
      .eq('id', own.id)
    if (error) throw error
    return n
  }
  const base = (rows || []).find((r) => !r.account_id) || {}
  const { error } = await platformDb.from('system_settings').insert({
    setting_key: SETTING_KEY,
    setting_name: base.setting_name || 'PM maximum concurrent assignments',
    setting_description: base.setting_description ?? null,
    setting_value_type: base.setting_value_type || 'number',
    setting_category: base.setting_category ?? null,
    setting_value: String(n),
    is_active: true,
  }) // account_id is filled by the database (the signed-in user's organisation)
  if (error) throw error
  return n
}

/**
 * Count active manager assignments for a user (non-terminal projects + non-completed programmes/portfolios).
 * @param {string} userId — public.users.id
 * @returns {Promise<number>}
 */
export async function getUserActiveAssignmentCount(userId) {
  if (!userId) return 0
  const statusIds = await getNonFinalProjectStatusIds()
  const [pRes, progRes, portRes] = await Promise.all([
    statusIds.length
      ? platformDb
          .from('projects')
          .select('id', { count: 'exact', head: true })
          .eq('project_manager_user_id', userId)
          .eq('is_deleted', false)
          .in('status_id', statusIds)
      : Promise.resolve({ count: 0 }),
    platformDb
      .from('programmes')
      .select('id', { count: 'exact', head: true })
      .eq('programme_manager_user_id', userId)
      .eq('is_deleted', false)
      .in('programme_status', ACTIVE_PROGRAMME_STATUSES),
    platformDb
      .from('portfolios')
      .select('id', { count: 'exact', head: true })
      .eq('portfolio_manager_user_id', userId)
      .eq('is_deleted', false)
      .in('portfolio_status', ACTIVE_PORTFOLIO_STATUSES),
  ])

  const pe = pRes.error
  const pge = progRes.error
  const poe = portRes.error
  if (pe) throw pe
  if (pge) throw pge
  if (poe) throw poe

  const base = (pRes.count || 0) + (progRes.count || 0) + (portRes.count || 0)
  let simExtra = 0
  try {
    const mod = await import('./sim/simManagerAssignmentService.js')
    if (typeof mod.getSimActiveAssignmentCountOnly === 'function') {
      simExtra = await mod.getSimActiveAssignmentCountOnly(userId)
    }
  } catch (e) {
    console.warn('Sim manager assignment count skipped:', e?.message || e)
  }
  return base + simExtra
}

/**
 * @param {string} userId
 * @returns {Promise<{ allowed: boolean, current: number, limit: number }>}
 */
export async function checkAssignmentLimit(userId) {
  const [current, limit] = await Promise.all([getUserActiveAssignmentCount(userId), getSystemAssignmentLimit()])
  return {
    allowed: current < limit,
    current,
    limit,
  }
}

/**
 * Users eligible to be assigned as managers (PMO Admin or Project Manager system roles).
 * @returns {Promise<Array<{ id: string, email: string, full_name: string | null }>>}
 */
export async function getEligibleManagers() {
  const { data: rolesRows, error: rErr } = await platformDb
    .from('roles')
    .select('id')
    .in('role_name', MANAGER_ROLE_NAMES)
    .eq('is_active', true)
    .eq('is_deleted', false)
  if (rErr) throw rErr
  const roleIds = (rolesRows || []).map((r) => r.id).filter(Boolean)
  if (roleIds.length === 0) return []

  const { data: ur, error: urErr } = await platformDb
    .from('user_roles')
    .select('user_id')
    .in('role_id', roleIds)
    .eq('is_active', true)
    .eq('is_deleted', false)
  if (urErr) throw urErr
  const userIds = [...new Set((ur || []).map((u) => u.user_id).filter(Boolean))]
  if (userIds.length === 0) return []

  const { data: users, error: uErr } = await platformDb
    .from('users')
    .select('id, email, full_name')
    .in('id', userIds)
    .eq('is_deleted', false)
    .order('full_name', { ascending: true })
  if (uErr) throw uErr
  return users || []
}

/**
 * Active assignment counts for many users in one round-trip per entity type (platform),
 * plus batched simulator counts when available.
 *
 * @param {string[]} userIds
 * @returns {Promise<Record<string, number>>}
 */
export async function getActiveAssignmentCountsForUsers(userIds = []) {
  const unique = [...new Set(userIds.filter(Boolean))]
  if (unique.length === 0) return {}

  const statusIds = await getNonFinalProjectStatusIds()
  const base = Object.fromEntries(unique.map((id) => [id, 0]))

  const [pRes, progRes, portRes] = await Promise.all([
    statusIds.length
      ? platformDb
          .from('projects')
          .select('project_manager_user_id')
          .eq('is_deleted', false)
          .in('status_id', statusIds)
          .in('project_manager_user_id', unique)
      : Promise.resolve({ data: [], error: null }),
    platformDb
      .from('programmes')
      .select('programme_manager_user_id')
      .eq('is_deleted', false)
      .in('programme_status', ACTIVE_PROGRAMME_STATUSES)
      .in('programme_manager_user_id', unique),
    platformDb
      .from('portfolios')
      .select('portfolio_manager_user_id')
      .eq('is_deleted', false)
      .in('portfolio_status', ACTIVE_PORTFOLIO_STATUSES)
      .in('portfolio_manager_user_id', unique),
  ])

  if (pRes.error) throw pRes.error
  if (progRes.error) throw progRes.error
  if (portRes.error) throw portRes.error

  for (const row of pRes.data || []) {
    const uid = row.project_manager_user_id
    if (uid != null && Object.prototype.hasOwnProperty.call(base, uid)) base[uid] += 1
  }
  for (const row of progRes.data || []) {
    const uid = row.programme_manager_user_id
    if (uid != null && Object.prototype.hasOwnProperty.call(base, uid)) base[uid] += 1
  }
  for (const row of portRes.data || []) {
    const uid = row.portfolio_manager_user_id
    if (uid != null && Object.prototype.hasOwnProperty.call(base, uid)) base[uid] += 1
  }

  let simByUser = {}
  try {
    const mod = await import('./sim/simManagerAssignmentService.js')
    if (typeof mod.getSimActiveAssignmentCountsForUsers === 'function') {
      simByUser = await mod.getSimActiveAssignmentCountsForUsers(unique)
    } else if (typeof mod.getSimActiveAssignmentCountOnly === 'function') {
      await Promise.all(
        unique.map(async (uid) => {
          simByUser[uid] = await mod.getSimActiveAssignmentCountOnly(uid)
        })
      )
    }
  } catch (e) {
    console.warn('Sim manager assignment counts skipped:', e?.message || e)
  }

  const out = {}
  for (const uid of unique) {
    out[uid] = base[uid] + (simByUser[uid] || 0)
  }
  return out
}

export async function listActiveProjectsForAssignment() {
  const statusIds = await getNonFinalProjectStatusIds()
  if (!statusIds.length) return []
  const { data, error } = await platformDb
    .from('projects')
    .select(
      `
      id,
      project_code,
      project_name,
      project_manager_user_id,
      status_id,
      project_statuses:status_id (status_code, status_name),
      manager:project_manager_user_id (id, full_name, email)
    `
    )
    .eq('is_deleted', false)
    .in('status_id', statusIds)
    .order('project_name', { ascending: true })
  if (error) throw error
  return data || []
}

export async function listActiveProgrammesForAssignment() {
  const { data, error } = await platformDb
    .from('programmes')
    .select(
      `
      id,
      programme_code,
      programme_name,
      programme_status,
      programme_manager_user_id,
      manager:programme_manager_user_id (id, full_name, email)
    `
    )
    .eq('is_deleted', false)
    .in('programme_status', ACTIVE_PROGRAMME_STATUSES)
    .order('programme_name', { ascending: true })
  if (error) throw error
  return data || []
}

export async function listActivePortfoliosForAssignment() {
  const { data, error } = await platformDb
    .from('portfolios')
    .select(
      `
      id,
      portfolio_code,
      portfolio_name,
      portfolio_status,
      portfolio_manager_user_id,
      manager:portfolio_manager_user_id (id, full_name, email)
    `
    )
    .eq('is_deleted', false)
    .in('portfolio_status', ACTIVE_PORTFOLIO_STATUSES)
    .order('portfolio_name', { ascending: true })
  if (error) throw error
  return data || []
}

/**
 * @returns {Promise<{ projects: object[], programmes: object[], portfolios: object[] }>}
 */
export async function getAllAssignmentsSummary() {
  const [projects, programmes, portfolios] = await Promise.all([
    listActiveProjectsForAssignment(),
    listActiveProgrammesForAssignment(),
    listActivePortfoliosForAssignment(),
  ])
  return { projects, programmes, portfolios }
}

/**
 * @param {string} projectId
 * @param {string} userId — public.users.id
 */
export async function assignProjectManager(projectId, userId) {
  const { data: project, error: pe } = await platformDb
    .from('projects')
    .select('id, project_manager_user_id')
    .eq('id', projectId)
    .eq('is_deleted', false)
    .single()
  if (pe) throw pe
  if (!project) throw new Error('Project not found')

  const previousId = project.project_manager_user_id
  if (previousId !== userId) {
    const { allowed, limit } = await checkAssignmentLimit(userId)
    if (!allowed) {
      throw new Error(`Manager has reached the maximum of ${limit} concurrent active assignments`)
    }
  }

  const pmRoleId = await getProjectManagerTemplateRoleId()

  const { error: ue } = await platformDb
    .from('projects')
    .update({ project_manager_user_id: userId, updated_at: new Date().toISOString() })
    .eq('id', projectId)
  if (ue) throw ue

  if (previousId && previousId !== userId) {
    const { data: prevRow } = await platformDb
      .from('project_memberships')
      .select('id')
      .eq('project_id', projectId)
      .eq('user_id', previousId)
      .eq('project_role_id', pmRoleId)
      .eq('is_active', true)
      .maybeSingle()
    if (prevRow?.id) {
      await platformDb.from('project_memberships').update({ is_active: false, updated_at: new Date().toISOString() }).eq('id', prevRow.id)
    }
  }

  const { data: existingNew } = await platformDb
    .from('project_memberships')
    .select('id, project_role_id')
    .eq('project_id', projectId)
    .eq('user_id', userId)
    .maybeSingle()

  if (existingNew?.id) {
    const { error: me } = await platformDb
      .from('project_memberships')
      .update({
        project_role_id: pmRoleId,
        invitation_status: 'accepted',
        is_active: true,
        updated_at: new Date().toISOString(),
      })
      .eq('id', existingNew.id)
    if (me) throw me
  } else {
    const { error: ie } = await platformDb.from('project_memberships').insert({
      project_id: projectId,
      user_id: userId,
      project_role_id: pmRoleId,
      invitation_status: 'accepted',
      is_active: true,
    })
    if (ie) throw ie
  }
}

export async function removeProjectManager(projectId) {
  const { data: project, error: pe } = await platformDb
    .from('projects')
    .select('id, project_manager_user_id')
    .eq('id', projectId)
    .single()
  if (pe) throw pe
  const uid = project?.project_manager_user_id
  const pmRoleId = await getProjectManagerTemplateRoleId()

  await platformDb
    .from('projects')
    .update({ project_manager_user_id: null, updated_at: new Date().toISOString() })
    .eq('id', projectId)

  if (uid) {
    const { data: row } = await platformDb
      .from('project_memberships')
      .select('id')
      .eq('project_id', projectId)
      .eq('user_id', uid)
      .eq('project_role_id', pmRoleId)
      .eq('is_active', true)
      .maybeSingle()
    if (row?.id) {
      await platformDb.from('project_memberships').update({ is_active: false, updated_at: new Date().toISOString() }).eq('id', row.id)
    }
  }
}

export async function assignProgrammeManager(programmeId, userId) {
  const { data: row, error } = await platformDb
    .from('programmes')
    .select('id, programme_manager_user_id')
    .eq('id', programmeId)
    .eq('is_deleted', false)
    .single()
  if (error) throw error
  if (!row) throw new Error('Programme not found')

  if (row.programme_manager_user_id !== userId) {
    const { allowed, limit } = await checkAssignmentLimit(userId)
    if (!allowed) {
      throw new Error(`Manager has reached the maximum of ${limit} concurrent active assignments`)
    }
  }

  const { error: ue } = await platformDb
    .from('programmes')
    .update({ programme_manager_user_id: userId, updated_at: new Date().toISOString() })
    .eq('id', programmeId)
  if (ue) throw ue
}

export async function removeProgrammeManager(programmeId) {
  const { error } = await platformDb
    .from('programmes')
    .update({ programme_manager_user_id: null, updated_at: new Date().toISOString() })
    .eq('id', programmeId)
  if (error) throw error
}

export async function assignPortfolioManager(portfolioId, userId) {
  const { data: row, error } = await platformDb
    .from('portfolios')
    .select('id, portfolio_manager_user_id')
    .eq('id', portfolioId)
    .eq('is_deleted', false)
    .single()
  if (error) throw error
  if (!row) throw new Error('Portfolio not found')

  if (row.portfolio_manager_user_id !== userId) {
    const { allowed, limit } = await checkAssignmentLimit(userId)
    if (!allowed) {
      throw new Error(`Manager has reached the maximum of ${limit} concurrent active assignments`)
    }
  }

  const { error: ue } = await platformDb
    .from('portfolios')
    .update({ portfolio_manager_user_id: userId, updated_at: new Date().toISOString() })
    .eq('id', portfolioId)
  if (ue) throw ue
}

export async function removePortfolioManager(portfolioId) {
  const { error } = await platformDb
    .from('portfolios')
    .update({ portfolio_manager_user_id: null, updated_at: new Date().toISOString() })
    .eq('id', portfolioId)
  if (error) throw error
}

/**
 * Current user's public.users.id
 * @returns {Promise<string>}
 */
export async function getCurrentPlatformUserId() {
  const {
    data: { user },
    error,
  } = await platformDb.auth.getUser()
  if (error) throw error
  if (!user?.id) throw new Error('Not authenticated')
  const { data: row, error: uErr } = await platformDb
    .from('users')
    .select('id')
    .eq('auth_user_id', user.id)
    .maybeSingle()
  if (uErr) throw uErr
  if (!row?.id) throw new Error('User profile not found')
  return row.id
}

/**
 * Programmes in portfolios where user is portfolio manager.
 * @param {string} userId — public.users.id
 */
export async function listProgrammesForPortfolioManager(userId) {
  if (!userId) return []
  const { data: portfolios, error: pErr } = await platformDb
    .from('portfolios')
    .select('id')
    .eq('portfolio_manager_user_id', userId)
    .eq('is_deleted', false)
    .in('portfolio_status', ACTIVE_PORTFOLIO_STATUSES)
  if (pErr) throw pErr
  const portfolioIds = (portfolios || []).map((p) => p.id).filter(Boolean)
  if (!portfolioIds.length) return []

  const { data, error } = await platformDb
    .from('programmes')
    .select(
      `
      id,
      programme_code,
      programme_name,
      programme_status,
      portfolio_id,
      programme_manager_user_id,
      portfolio:portfolio_id (id, portfolio_name, portfolio_code),
      manager:programme_manager_user_id (id, full_name, email)
    `
    )
    .in('portfolio_id', portfolioIds)
    .eq('is_deleted', false)
    .in('programme_status', ACTIVE_PROGRAMME_STATUSES)
    .order('programme_name', { ascending: true })
  if (error) throw error
  return data || []
}

/**
 * Projects in programmes under portfolios the user manages.
 * @param {string} userId — public.users.id
 */
export async function listProjectsForPortfolioManager(userId) {
  if (!userId) return []
  const programmes = await listProgrammesForPortfolioManager(userId)
  const programmeIds = programmes.map((p) => p.id).filter(Boolean)
  if (!programmeIds.length) return []

  const { data: links, error: lErr } = await platformDb
    .from('programme_projects')
    .select('project_id, programme_id')
    .in('programme_id', programmeIds)
    .or('is_deleted.eq.false,is_deleted.is.null')
  if (lErr) throw lErr
  const projectIds = [...new Set((links || []).map((l) => l.project_id).filter(Boolean))]
  if (!projectIds.length) return []

  const statusIds = await getNonFinalProjectStatusIds()
  let query = platformDb
    .from('projects')
    .select(
      `
      id,
      project_code,
      project_name,
      project_manager_user_id,
      status_id,
      project_statuses:status_id (status_code, status_name),
      manager:project_manager_user_id (id, full_name, email)
    `
    )
    .in('id', projectIds)
    .eq('is_deleted', false)
  if (statusIds.length) query = query.in('status_id', statusIds)
  const { data, error } = await query.order('project_name', { ascending: true })
  if (error) throw error
  return data || []
}

/**
 * Projects in programmes where user is programme manager.
 * @param {string} userId — public.users.id
 */
export async function listProjectsForProgrammeManager(userId) {
  if (!userId) return []
  const { data: programmes, error: progErr } = await platformDb
    .from('programmes')
    .select('id')
    .eq('programme_manager_user_id', userId)
    .eq('is_deleted', false)
    .in('programme_status', ACTIVE_PROGRAMME_STATUSES)
  if (progErr) throw progErr
  const programmeIds = (programmes || []).map((p) => p.id).filter(Boolean)
  if (!programmeIds.length) return []

  const { data: links, error: lErr } = await platformDb
    .from('programme_projects')
    .select('project_id')
    .in('programme_id', programmeIds)
    .or('is_deleted.eq.false,is_deleted.is.null')
  if (lErr) throw lErr
  const projectIds = [...new Set((links || []).map((l) => l.project_id).filter(Boolean))]
  if (!projectIds.length) return []

  const statusIds = await getNonFinalProjectStatusIds()
  let query = platformDb
    .from('projects')
    .select(
      `
      id,
      project_code,
      project_name,
      project_manager_user_id,
      status_id,
      project_statuses:status_id (status_code, status_name),
      manager:project_manager_user_id (id, full_name, email)
    `
    )
    .in('id', projectIds)
    .eq('is_deleted', false)
  if (statusIds.length) query = query.in('status_id', statusIds)
  const { data, error } = await query.order('project_name', { ascending: true })
  if (error) throw error
  return data || []
}
