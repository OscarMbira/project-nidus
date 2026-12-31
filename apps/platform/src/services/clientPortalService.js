/**
 * Client Portal service (GAP-07, v963 Phase 10) — Portal configs / Sections / Guests CRUD.
 * Reuses the generic pmis-gaps gapDataService helpers for plain single-table CRUD.
 * Mirrors the shape of intakeFormService.js (dual-mode via `{ sim }`, same as okrService.js).
 *
 * v1371: sections, guests, invitations and access links moved to the shared portal service
 * (@nidus/shared/portalEvidence/portalService.js) and server functions (SQL v1726). The browser never makes or sees
 * a guest's access token. getPortal accepts the portal's name in the address (portal_slug, rule 16.3) or its id.
 */
import { platformDb, simDb } from '@nidus/supabase'
import {
  listGapRecords,
  getGapRecord,
  createGapRecord,
  updateGapRecord,
} from '../modules/pmis-gaps/services/gapDataService'
import { isUuid } from '@nidus/shared/portalEvidence/portalService.js'

function client(sim) {
  return sim ? simDb : platformDb
}

function randomSlugSuffix() {
  return Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => b.toString(16).padStart(2, '0')).join('')
}

function slugify(name) {
  return String(name || 'portal')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 60) || 'portal'
}

// ── Portals ────────────────────────────────────────────────────────────────

export async function listPortals({ sim = false } = {}) {
  const rows = await listGapRecords('client_portal_configs', { sim, orderBy: 'portal_name', ascending: true })
  return (rows || []).filter((r) => !r.is_deleted)
}

export async function getPortal(id, { sim = false } = {}) {
  if (isUuid(id)) return getGapRecord('client_portal_configs', id, { sim })
  const { data, error } = await client(sim).from('client_portal_configs').select('*').eq('portal_slug', id).eq('is_deleted', false).maybeSingle()
  if (error) throw error
  return data
}

export async function createPortal(payload, opts = {}) {
  const { sim = false } = opts
  const portal_slug = payload.portal_slug?.trim() || `${slugify(payload.portal_name)}-${randomSlugSuffix()}`
  return createGapRecord('client_portal_configs', { ...payload, portal_slug }, { sim, setCreatedBy: true })
}

export async function updatePortal(id, payload, opts = {}) {
  const { sim = false } = opts
  return updateGapRecord('client_portal_configs', id, payload, { sim })
}

export async function deletePortal(id, { sim = false } = {}) {
  return updateGapRecord('client_portal_configs', id, { is_deleted: true }, { sim })
}

/** Projects the current user can create a portal for (client_portal_configs.project_id is NOT NULL). */
export async function listProjectOptions({ sim = false } = {}) {
  const db = client(sim)
  const table = sim ? 'practice_projects' : 'projects'
  const select = sim ? 'id, project_name' : 'id, project_name, project_code'
  const query = db.from(table).select(select).order('project_name', { ascending: true })
  const { data, error } = sim ? await query : await query.eq('is_deleted', false)
  if (error) throw error
  return data || []
}
