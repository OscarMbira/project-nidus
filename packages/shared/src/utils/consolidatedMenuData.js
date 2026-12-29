/**
 * Consolidated role menus (v1341) — data loading for the pure engine in
 * `@nidus/config/consolidatedMenu.js`. Shared by Platform and Simulator (`app` picks the
 * section rows and the per-project switch-off table).
 *
 * Performance (rule 66, R6): the switch, version stamp, project context and user roles load in
 * one Promise.all; sections / slots / placements / defaults are cached in sessionStorage per
 * app + placement key + version stamp, so a warm load adds no round trip beyond the parallel batch.
 * Cache refresh (R5): any placement / section / slot / default-section write bumps
 * `menu_placement_version`, which changes the cache key.
 */
import { platformDb, simDb } from '@nidus/supabase'
import { getInternalUserIdForAuthUser } from './internalUserId'
import { filterMenuRowsByModuleAccess, loadModuleAccess } from '../services/moduleAccessService.js'
import { buildConsolidatedMenu, resolvePlacementKey, COMPACT_PLACEMENT_KEYS } from '@nidus/config/consolidatedMenu'

const BUNDLE_CACHE_PREFIX = 'nidus:menuPlacements:'
const PAGE_SIZE = 1000

/** Event the app fires after anything that changes a project's menu (switch-off, industries). */
export const MENU_CONTEXT_CHANGED_EVENT = 'nidus-menu-context-changed'

/**
 * v1360 F70: answers shared between the early start (prefetchConsolidatedMenu) and the build.
 * Simultaneous callers get one request; an answer is kept for MEMO_TTL_MS only when `keep(value)`
 * says so (empty role lists are not kept, so a role granted just now shows at once).
 */
const MEMO_TTL_MS = 10 * 1000
const _memo = new Map()

function shared(key, load, keep = () => true) {
  const hit = _memo.get(key)
  if (hit && (hit.pending || Date.now() - hit.at < MEMO_TTL_MS)) return hit.promise
  const entry = { pending: true, at: 0, promise: null }
  entry.promise = Promise.resolve()
    .then(load)
    .then((value) => {
      if (_memo.get(key) === entry) {
        if (keep(value)) Object.assign(entry, { pending: false, at: Date.now() })
        else _memo.delete(key)
      }
      return value
    }, (err) => {
      if (_memo.get(key) === entry) _memo.delete(key)
      throw err
    })
  _memo.set(key, entry)
  return entry.promise
}

/** Forget every shared answer (menu context or switch changes; tests). */
export function clearConsolidatedMenuMemo() {
  _memo.clear()
}

export function notifyMenuContextChanged() {
  clearConsolidatedMenuMemo()
  try {
    if (typeof window !== 'undefined') window.dispatchEvent(new Event(MENU_CONTEXT_CHANGED_EVENT))
  } catch {
    // ignore
  }
}

function readBundleCache(key) {
  try {
    if (typeof sessionStorage === 'undefined') return null
    const raw = sessionStorage.getItem(key)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

function writeBundleCache(key, value) {
  try {
    if (typeof sessionStorage === 'undefined') return
    // One bundle per app + placement key: drop older versions.
    const prefix = key.slice(0, key.lastIndexOf(':') + 1)
    for (let i = sessionStorage.length - 1; i >= 0; i -= 1) {
      const k = sessionStorage.key(i)
      if (k && k !== key && k.startsWith(prefix)) sessionStorage.removeItem(k)
    }
    sessionStorage.setItem(key, JSON.stringify(value))
  } catch {
    // storage full or unavailable — next load fetches again
  }
}

async function fetchAllPages(build) {
  const rows = []
  let offset = 0
  for (;;) {
    const { data, error } = await build().range(offset, offset + PAGE_SIZE - 1)
    if (error) throw error
    const batch = data || []
    rows.push(...batch)
    if (batch.length < PAGE_SIZE) break
    offset += batch.length
  }
  return rows
}

const SWITCH_CACHE_KEY = 'nidus:menuSwitch:system'
const SWITCH_CACHE_TTL_MS = 2 * 60 * 1000

/**
 * Is the consolidated sidebar switched on system-wide (v1528)?
 * `accountId` is ignored (kept for call-site compatibility). Cached for two minutes
 * so orgs keep today's sidebar path with at most one small query per two minutes (rule 66).
 * No row / SQL not applied → false (legacy pack-grouped sidebar).
 */
export async function isConsolidatedMenuEnabled(_accountId, { force = false } = {}) {
  if (!force) {
    const cached = readBundleCache(SWITCH_CACHE_KEY)
    if (cached && Date.now() - cached.at < SWITCH_CACHE_TTL_MS) return !!cached.enabled
    // v1360 F70: callers asking at once share one request (then sessionStorage keeps it).
    return shared('switch', readConsolidatedMenuSwitch, () => false)
  }
  return readConsolidatedMenuSwitch()
}

async function readConsolidatedMenuSwitch() {
  const { data, error } = await platformDb
    .from('system_menu_settings')
    .select('consolidated_menu_enabled')
    .eq('id', 1)
    .maybeSingle()
  const enabled = error ? false : !!data?.consolidated_menu_enabled
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(SWITCH_CACHE_KEY, JSON.stringify({ enabled, at: Date.now() }))
    }
  } catch {
    // ignore
  }
  return enabled
}

/** Forget the cached switch (e.g. after a menu context change). */
export function clearConsolidatedMenuSwitchCache() {
  clearConsolidatedMenuMemo()
  try {
    if (typeof sessionStorage === 'undefined') return
    sessionStorage.removeItem(SWITCH_CACHE_KEY)
    // Drop any legacy per-account switch cache keys from before v1528
    for (let i = sessionStorage.length - 1; i >= 0; i -= 1) {
      const k = sessionStorage.key(i)
      if (k && k.startsWith('nidus:menuSwitch:')) sessionStorage.removeItem(k)
    }
  } catch {
    // ignore
  }
}

function loadPlacementVersion() {
  return shared('version', readPlacementVersion, (v) => v != null)
}

async function readPlacementVersion() {
  const { data, error } = await platformDb.from('menu_placement_version').select('version').eq('id', 1).maybeSingle()
  if (error) return null
  return data?.version ?? null
}

/** Sections, slots, placements for one key, and default sections — cached per version. */
export async function loadPlacementBundle(app, placementKey, version) {
  const cacheKey = `${BUNDLE_CACHE_PREFIX}${app}:${placementKey}:${version ?? 'none'}`
  const cached = version != null ? readBundleCache(cacheKey) : null
  if (cached) return cached
  // v1360 F70: the early start and the build share one load (sessionStorage keeps it after).
  return shared(`bundle:${cacheKey}`, () => readPlacementBundle(app, placementKey, version, cacheKey), () => false)
}

async function readPlacementBundle(app, placementKey, version, cacheKey) {

  const [sectionsRes, slotsRes, placements, defaults] = await Promise.all([
    platformDb.from('menu_sections').select('section_code, label, icon, sort_order, is_footer, overflow_label, is_active').eq('app', app),
    platformDb.from('menu_slots').select('slot_key, label, section_code, sort_order, is_active').eq('app', app),
    fetchAllPages(() => platformDb
      .from('menu_item_placements')
      .select('menu_item_id, section_code, parent_menu_item_id, slot_key, sort_order, scope, is_active')
      .eq('placement_key', placementKey)
      .eq('is_active', true)
      .order('id', { ascending: true })),
    fetchAllPages(() => platformDb
      .from('menu_items')
      .select('id, default_section_code')
      .not('default_section_code', 'is', null)
      .order('id', { ascending: true })),
  ])
  if (sectionsRes.error) throw sectionsRes.error
  if (slotsRes.error) throw slotsRes.error

  // Consolidated-only catalogue rows (is_visible = FALSE, e.g. the Project Settings sub-menu and
  // Industry Modules): hidden from today's sidebar, shown only where a placement puts them.
  const placedIds = [...new Set(placements.flatMap((p) => [p.menu_item_id, p.parent_menu_item_id]).filter(Boolean))]
  // v1360 F69: the batches are fetched side by side (they were one after another: ~1.3 s at sign-in).
  const batches = []
  for (let i = 0; i < placedIds.length; i += 100) batches.push(placedIds.slice(i, i + 100))
  const batchResults = await Promise.all(batches.map((ids) => platformDb
    .from('menu_items')
    .select('id, menu_code, menu_label, menu_icon, route_path')
    .in('id', ids)
    .eq('is_visible', false)
    .eq('is_active', true)))
  const extraItems = batchResults.flatMap(({ data }) => data || [])

  const bundle = {
    sections: sectionsRes.data || [],
    slots: slotsRes.data || [],
    placements,
    defaults: defaults.map((d) => [d.id, d.default_section_code]),
    extraItems,
  }
  if (version != null) writeBundleCache(cacheKey, bundle)
  return bundle
}

/** The open project's industries (primary first) and switched-off items. */
export function loadProjectMenuContext(app, projectId) {
  if (!projectId) return Promise.resolve({ industries: [], disabledItemIds: [] })
  return shared(`project:${app}:${projectId}`, () => readProjectMenuContext(app, projectId))
}

async function readProjectMenuContext(app, projectId) {
  if (app === 'simulator') {
    const [indRes, offRes] = await Promise.all([
      simDb.from('practice_project_industries').select('industry_category_id, is_primary, added_at').eq('practice_project_id', projectId),
      simDb.from('practice_project_disabled_menu_items').select('menu_item_id').eq('practice_project_id', projectId),
    ])
    return {
      industries: orderIndustries(indRes.data || [], 'added_at'),
      disabledItemIds: offRes.error ? [] : (offRes.data || []).map((r) => r.menu_item_id),
    }
  }
  const [indRes, offRes, projRes] = await Promise.all([
    // project_industries has added_at (v1112), not created_at — a wrong column fails the query
    // and silently drops a composite project's secondary industries.
    platformDb.from('project_industries').select('industry_category_id, is_primary, added_at').eq('project_id', projectId),
    platformDb.from('project_disabled_menu_items').select('menu_item_id').eq('project_id', projectId),
    platformDb.from('projects').select('industry_category_id').eq('id', projectId).maybeSingle(),
  ])
  let industries = orderIndustries(indRes.error ? [] : (indRes.data || []), 'added_at')
  if (industries.length === 0 && projRes.data?.industry_category_id) {
    industries = [{ industry_category_id: projRes.data.industry_category_id, is_primary: true }]
  }
  return {
    industries,
    disabledItemIds: offRes.error ? [] : (offRes.data || []).map((r) => r.menu_item_id),
  }
}

function orderIndustries(rows, dateKey) {
  return [...rows].sort((a, b) =>
    Number(!!b.is_primary) - Number(!!a.is_primary) || String(a[dateKey] || '').localeCompare(String(b[dateKey] || '')))
}

/** The user's roles with project scope and custom-role "menu based on" (D25, D26). */
export function loadUserMenuRoles(authUserId) {
  if (!authUserId) return Promise.resolve([])
  return shared(`roles:${authUserId}`, () => readUserMenuRoles(authUserId), (r) => r.length > 0)
}

async function readUserMenuRoles(authUserId) {
  const userRow = { id: await getInternalUserIdForAuthUser(authUserId) }
  if (!userRow?.id) return []
  const { data: urRows, error } = await platformDb
    .from('user_roles')
    .select('role_id, project_id, is_deleted')
    .eq('user_id', userRow.id)
    .eq('is_active', true)
  if (error) return []
  const rows = (urRows || []).filter((r) => !r.is_deleted && r.role_id)
  if (rows.length === 0) return []
  const ids = [...new Set(rows.map((r) => r.role_id))]
  let roleRes = await platformDb.from('roles').select('id, role_name, account_id, menu_layout_key').in('id', ids)
  if (roleRes.error) {
    // menu_layout_key arrives with SQL v1456 (D25); before that, built-in mapping only.
    roleRes = await platformDb.from('roles').select('id, role_name, account_id').in('id', ids)
  }
  const byId = new Map((roleRes.data || []).map((r) => [r.id, r]))
  return rows
    .map((r) => ({ ...(byId.get(r.role_id) || {}), project_id: r.project_id || null }))
    .filter((r) => r.role_name)
}

const REGISTER_ROUTE = /^\/(platform|simulator)\/local-registers\/([0-9a-f-]{36})$/i

/**
 * Register menu routes carry the register id, but the register page rewrites its address to the
 * register key (rule 16.3). Give those tabs the key address too, so the slot tab strip still finds
 * the page (findSlotTabsForRoute checks `aliases`). One small query, only when a slot has registers.
 */
async function withRegisterKeyAliases(app, slotTabs = []) {
  const ids = new Set()
  for (const strip of slotTabs) for (const t of strip.tabs || []) {
    const m = REGISTER_ROUTE.exec(String(t.route || '').split('?')[0])
    if (m) ids.add(m[2].toLowerCase())
  }
  if (ids.size === 0) return slotTabs
  try {
    const client = app === 'simulator' ? simDb : platformDb
    const { data, error } = await client.from('local_registers').select('id, register_key').in('id', [...ids])
    if (error || !data) return slotTabs
    const keyById = new Map(data.filter((r) => r.register_key).map((r) => [String(r.id).toLowerCase(), r.register_key]))
    return slotTabs.map((strip) => ({
      ...strip,
      tabs: (strip.tabs || []).map((t) => {
        const m = REGISTER_ROUTE.exec(String(t.route || '').split('?')[0])
        const key = m && keyById.get(m[2].toLowerCase())
        return key ? { ...t, aliases: [`/${m[1]}/local-registers/${key}`] } : t
      }),
    }))
  } catch {
    return slotTabs
  }
}

/**
 * v1343 (D12): the user's role on an open Simulator practice project
 * (sim.practice_project_memberships stores the auth user id and a role name).
 * @returns {Promise<Array<{ role_name: string, project_id: string }>>}
 */
export function loadPracticeProjectRoles(practiceProjectId, authUserId) {
  if (!practiceProjectId || !authUserId) return Promise.resolve([])
  return shared(`practice:${practiceProjectId}:${authUserId}`, () => readPracticeProjectRoles(practiceProjectId, authUserId), (r) => r.length > 0)
}

async function readPracticeProjectRoles(practiceProjectId, authUserId) {
  const { data, error } = await simDb
    .from('practice_project_memberships')
    .select('role_name')
    .eq('practice_project_id', practiceProjectId)
    .eq('user_id', authUserId)
    .eq('is_active', true)
  if (error) return []
  return (data || []).filter((r) => r.role_name).map((r) => ({ role_name: r.role_name, project_id: practiceProjectId }))
}

/**
 * The organisation's industry pack map, shared between the early start and the build (v1360 F70).
 * `load(accountId)` is the app's own loader (Platform and Simulator bind different services).
 */
export function loadSharedPackMap(accountId, load) {
  if (!accountId || typeof load !== 'function') return Promise.resolve(null)
  return shared(`packs:${accountId}`, () => load(accountId), (v) => v != null)
}

/**
 * v1360 F70: start the consolidated sidebar's look-ups while the role menu is still loading, so
 * the build that follows finds them answered (it started them only after the whole role menu had
 * arrived: ~1.7 s more at sign-in). Never throws; a wrong guess only warms an unused key.
 * @param {{ app: 'platform'|'simulator', authUserId: string|null, layout: 'pm'|'tm'|'pmo'|null,
 *   projectId: string|null, getAccountId?: () => Promise<string|null>,
 *   getPackMap?: (accountId: string) => Promise<object|null> }} input
 */
export async function prefetchConsolidatedMenu({ app, authUserId, layout, projectId, getAccountId, getPackMap }) {
  try {
    if (!authUserId || !(await isConsolidatedMenuEnabled())) return
    const openProjectId = layout === 'pm' || layout === 'tm' ? (projectId || null) : null
    if (typeof getAccountId === 'function') {
      getAccountId().then((acc) => loadSharedPackMap(acc, getPackMap)).catch(() => {})
    }
    loadProjectMenuContext(app, openProjectId).catch(() => {})
    const [version, platformRoles, practiceRoles] = await Promise.all([
      loadPlacementVersion(),
      loadUserMenuRoles(authUserId).catch(() => []),
      app === 'simulator' ? loadPracticeProjectRoles(openProjectId, authUserId).catch(() => []) : [],
    ])
    const { key } = resolvePlacementKey({
      layout,
      roles: [...practiceRoles, ...platformRoles],
      projectId: openProjectId,
      projectOpen: !!openProjectId,
    })
    await loadPlacementBundle(app, key, version)
  } catch {
    // the build loads whatever is missing
  }
}

/**
 * v1360 F78: read the open project's industries and switched-off menu items as soon as the project
 * is known, instead of when the sidebar build reaches them (after the role's grants, ~0.5 s later at
 * sign-in). Shares the answer with the build through the same 10 s memory. Never throws.
 * @param {'platform'|'simulator'} app
 * @param {string|null} projectId
 */
export async function prefetchProjectMenuContext(app, projectId) {
  try {
    if (!projectId || !(await isConsolidatedMenuEnabled())) return
    await loadProjectMenuContext(app, projectId)
  } catch {
    // the build loads it
  }
}

function collectIds(nodes, idToCode) {
  for (const n of nodes || []) {
    if (n?.id && n?.menu_code) idToCode.set(n.id, n.menu_code)
    collectIds(n?.children, idToCode)
  }
  return idToCode
}

/**
 * Build the consolidated sidebar for the current user. Call only when
 * `isConsolidatedMenuEnabled(accountId)` is true.
 * @param {{
 *   app: 'platform'|'simulator',
 *   tree: object[],                 finished role-filtered tree (before pack grouping)
 *   accountId: string|null,
 *   authUserId: string|null,
 *   layout: 'pm'|'tm'|'pmo'|null,
 *   projectId: string|null,         open project (practice project in the Simulator)
 *   packMap: Promise|{ sections: Array<{packId, industryCategoryId, packName, isPrimary}>, menuCodeToPack: Map }|null,
 *                                   every organisation industry (unrestricted); may be a promise so it
 *                                   loads in the same parallel batch (R6)
 * }} input
 */
export async function buildConsolidatedMenuForUser({ app, tree, accountId, authUserId, layout, projectId, packMap }) {
  if (!accountId || !Array.isArray(tree) || tree.length === 0) return { enabled: false }
  const [version, projectCtx, platformRoles, practiceRoles, packMapResolved, moduleAccess] = await Promise.all([
    loadPlacementVersion(),
    loadProjectMenuContext(app, projectId).catch(() => ({ industries: [], disabledItemIds: [] })),
    loadUserMenuRoles(authUserId).catch(() => []),
    app === 'simulator' ? loadPracticeProjectRoles(projectId, authUserId).catch(() => []) : [],
    Promise.resolve(packMap).catch(() => null),
    loadModuleAccess(app), // v1363 Step 0: never rejects; on error nothing is hidden
  ])
  // v1343 (D12): a practice project's own membership role (e.g. Project Administrator) counts
  // as the role on the open project (D26), so practice members get the matching menu.
  const roles = [...practiceRoles, ...platformRoles]

  const { key, homeOnly } = resolvePlacementKey({ layout, roles, projectId, projectOpen: !!projectId })
  const bundle = await loadPlacementBundle(app, key, version)

  const idToCode = collectIds(tree, new Map())
  // v1363 Step 0: consolidated-only rows skip useMenu's module filter, so drop switched-off modules here too.
  const extraNodes = filterMenuRowsByModuleAccess(bundle.extraItems || [], moduleAccess)
    .filter((m) => m?.id && m?.menu_code && !idToCode.has(m.id))
    .map((m) => ({ id: m.id, menu_code: m.menu_code, menu_label: m.menu_label, menu_icon: m.menu_icon, route_path: m.route_path, children: [] }))
  for (const m of extraNodes) idToCode.set(m.id, m.menu_code)
  const fullTree = extraNodes.length > 0 ? [...tree, ...extraNodes] : tree
  const placements = bundle.placements
    .map((p) => ({
      ...p,
      menu_code: idToCode.get(p.menu_item_id) || null,
      parent_code: p.parent_menu_item_id ? idToCode.get(p.parent_menu_item_id) || null : null,
    }))
    .filter((p) => p.menu_code)
  const defaultSectionByCode = new Map(
    bundle.defaults.map(([id, section]) => [idToCode.get(id), section]).filter(([code]) => !!code),
  )
  const disabledCodes = new Set(projectCtx.disabledItemIds.map((id) => idToCode.get(id)).filter(Boolean))

  const packSections = packMapResolved?.sections || []
  const packByIndustry = new Map(packSections.map((s) => [s.industryCategoryId, s.packId]))
  const allowedPackIds = projectCtx.industries.map((r) => packByIndustry.get(r.industry_category_id)).filter(Boolean)
  const organisationPackIds = [...packSections]
    .sort((a, b) => Number(!!b.isPrimary) - Number(!!a.isPrimary))
    .map((s) => s.packId)
  const includeOrganisationScope = layout === 'pmo' || key === 'portfolio' || key === 'programme'

  const result = buildConsolidatedMenu({
    tree: fullTree,
    sections: bundle.sections,
    slots: bundle.slots,
    placements,
    defaultSectionByCode,
    packOfCode: packMapResolved?.menuCodeToPack || new Map(),
    allowedPackIds,
    organisationPackIds,
    includeOrganisationScope,
    disabledCodes,
    homeOnly,
    useDefaults: !COMPACT_PLACEMENT_KEYS.has(key),
    packLabels: new Map(packSections.map((s) => [s.packId, s.packName])),
  })

  return {
    enabled: true,
    placementKey: key,
    homeOnly,
    projectId: projectId || null,
    version,
    items: result.items,
    slotTabs: await withRegisterKeyAliases(app, result.slotTabs),
    pageIndex: result.pageIndex,
    unplaced: result.unplaced,
    packNames: packSections.map((s) => [s.packId, s.packName]),
  }
}
