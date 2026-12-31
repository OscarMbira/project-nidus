/**
 * Client Portal service (GAP-07, v963 Phase 10) — Simulator mirror of
 * apps/platform/src/services/clientPortalService.js. Always targets the `sim` schema (simDb).
 * sim.client_portal_configs links to sim.practice_projects via `practice_project_id`
 * (SQL/v963h_client_portal_sim_schema_mirror.sql), NOT NULL — every portal must be created
 * against a practice project.
 *
 * v1371: sections, guests, invitations and access links moved to the shared portal service
 * (@nidus/shared/portalEvidence/portalService.js) and server functions (SQL v1726). The browser never makes or sees
 * a guest's access token. getPortal accepts the portal's name in the address (portal_slug, rule 16.3) or its id.
 */
import { simDb } from '@nidus/supabase'
import {
  listGapRecords,
  getGapRecord,
  createGapRecord,
  updateGapRecord,
} from '../modules/pmis-gaps/services/gapDataService'
import { isUuid } from '@nidus/shared/portalEvidence/portalService.js'

const SIM = { sim: true }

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

export async function listPortals() {
  const rows = await listGapRecords('client_portal_configs', { ...SIM, orderBy: 'portal_name', ascending: true })
  return (rows || []).filter((r) => !r.is_deleted)
}

export async function getPortal(id) {
  if (isUuid(id)) return getGapRecord('client_portal_configs', id, SIM)
  const { data, error } = await simDb.from('client_portal_configs').select('*').eq('portal_slug', id).eq('is_deleted', false).maybeSingle()
  if (error) throw error
  return data
}

export async function createPortal(payload) {
  const portal_slug = payload.portal_slug?.trim() || `${slugify(payload.portal_name)}-${randomSlugSuffix()}`
  return createGapRecord('client_portal_configs', { ...payload, portal_slug }, { ...SIM, setCreatedBy: true })
}

export async function updatePortal(id, payload) {
  return updateGapRecord('client_portal_configs', id, payload, SIM)
}

export async function deletePortal(id) {
  return updateGapRecord('client_portal_configs', id, { is_deleted: true }, SIM)
}

/** Practice projects the current user can create a portal for (practice_project_id is NOT NULL). */
export async function listProjectOptions() {
  const { data, error } = await simDb
    .from('practice_projects')
    .select('id, project_name')
    .order('project_name', { ascending: true })
  if (error) throw error
  return data || []
}
