/**
 * Platform project URLs use /platform/projects/:key where :key is project_code
 * when available, or id (UUID) as fallback. Supports legacy UUID bookmarks.
 */

import { platformDb } from '@nidus/supabase';

/** Loose UUID (matches legacy URLs and common generators) */
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * @param {string | undefined | null} s
 * @returns {boolean}
 */
export function looksLikeProjectUuid(s) {
  if (s == null || typeof s !== 'string') return false;
  const t = s.trim();
  return UUID_RE.test(t);
}

/**
 * Decode route segment (React Router usually passes decoded params; this is safe if double-encoded).
 * @param {string | undefined | null} raw
 * @returns {string}
 */
export function decodeProjectRouteSegment(raw) {
  if (raw == null || raw === '') return '';
  try {
    return decodeURIComponent(String(raw).trim());
  } catch {
    return String(raw).trim();
  }
}

/**
 * Segment for URLs: prefer project_code, else id.
 * @param {{ id?: string, project_code?: string | null } | null | undefined} project
 * @returns {string}
 */
export function projectPathSegmentFromProject(project) {
  if (!project) return '';
  const code = project.project_code != null && String(project.project_code).trim() !== ''
    ? String(project.project_code).trim()
    : null;
  const key = code || project.id || '';
  return key ? encodeURIComponent(key) : '';
}

/**
 * `/platform/projects/<encodedKey>[/extra...]`
 * @param {string} routeKeyDecoded — decoded segment (code or uuid), not pre-encoded
 * @param {...string} extraSegments — not encoded (e.g. 'cms', 'edit')
 * @returns {string}
 */
export function platformProjectPath(routeKeyDecoded, ...extraSegments) {
  if (!routeKeyDecoded) return '/platform/projects';
  const base = `/platform/projects/${encodeURIComponent(routeKeyDecoded)}`;
  if (!extraSegments.length) return base;
  return [base, ...extraSegments].join('/');
}

/**
 * @param {string} projectKeyDecoded — project id (UUID) or project_code
 * @param {string} riskKeyDecoded — risk id or risk_code
 */
export function platformRiskPath(projectKeyDecoded, riskKeyDecoded) {
  const pk = String(projectKeyDecoded || '').trim();
  const rk = String(riskKeyDecoded || '').trim();
  if (!pk || !rk) return '/platform/projects';
  return `${platformProjectPath(pk, 'risks', encodeURIComponent(rk))}`;
}

/**
 * @param {string} projectKeyDecoded
 * @param {string} issueKeyDecoded — issue id or issue_code
 */
export function platformIssuePath(projectKeyDecoded, issueKeyDecoded) {
  const pk = String(projectKeyDecoded || '').trim();
  const ik = String(issueKeyDecoded || '').trim();
  if (!pk || !ik) return '/platform/projects';
  return `${platformProjectPath(pk, 'issues', encodeURIComponent(ik))}`;
}

// v1360 F45: every component using usePlatformProjectId resolved the same project again (8 of a PM
// sign-in's 13 projects requests). Answers are kept briefly and simultaneous callers share one
// request. Only found values are kept, and only for a minute (a project can be renamed or deleted).
const PROJECT_KEY_TTL_MS = 60_000;
const projectKeyMemo = new Map();

function memoProjectKey(cacheKey, load) {
  const hit = projectKeyMemo.get(cacheKey);
  if (hit && (hit.pending || Date.now() - hit.at < PROJECT_KEY_TTL_MS)) return hit.pending || Promise.resolve(hit.value);
  const pending = load().then((value) => {
    if (value) projectKeyMemo.set(cacheKey, { value, at: Date.now() });
    else projectKeyMemo.delete(cacheKey);
    return value;
  }, (err) => {
    projectKeyMemo.delete(cacheKey);
    throw err;
  });
  projectKeyMemo.set(cacheKey, { pending });
  return pending;
}

/** Tests only: forget remembered project keys. */
export function clearProjectKeyMemo() {
  projectKeyMemo.clear();
}

/**
 * Resolve URL segment to projects.id (UUID).
 * @param {string} segment — decoded project code or uuid
 * @returns {Promise<string | null>}
 */
export async function resolveProjectIdFromRouteSegment(segment) {
  const key = String(segment || '').trim();
  if (!key) return null;
  return memoProjectKey(`id:${key}`, () => lookupProjectIdFromRouteSegment(key));
}

async function lookupProjectIdFromRouteSegment(key) {
  // A UUID is only a project id when that project row exists. Record ids
  // (assumptions, risks, …) are also UUIDs and must not be treated as projects.
  if (looksLikeProjectUuid(key)) {
    const { data, error } = await platformDb
      .from('projects')
      .select('id')
      .eq('id', key)
      .eq('is_deleted', false)
      .maybeSingle();
    if (error && error.code !== 'PGRST116') {
      console.warn('resolveProjectIdFromRouteSegment:', error.message);
      return key;
    }
    return data?.id || null;
  }

  const tryRow = async (builder) => {
    const { data, error } = await builder.maybeSingle();
    if (error && error.code !== 'PGRST116') {
      console.warn('resolveProjectIdFromRouteSegment:', error.message);
    }
    return data?.id || null;
  };

  let id = await tryRow(
    platformDb
      .from('projects')
      .select('id')
      .eq('project_code', key)
      .eq('is_deleted', false),
  );
  if (id) return id;

  // Case-insensitive match (DB collation / client casing can differ)
  id = await tryRow(
    platformDb
      .from('projects')
      .select('id')
      .ilike('project_code', key)
      .eq('is_deleted', false),
  );
  return id;
}

/**
 * Prefer project_code for friendly URLs; fall back to id (UUID).
 * @param {string} idOrSegment — projects.id UUID or already a code
 * @returns {Promise<string | null>}
 */
export async function resolveProjectRouteKeyFromId(idOrSegment) {
  const key = String(idOrSegment || '').trim();
  if (!key) return null;
  if (!looksLikeProjectUuid(key)) return key;
  return memoProjectKey(`code:${key}`, () => lookupProjectRouteKeyFromId(key));
}

async function lookupProjectRouteKeyFromId(key) {

  const { data, error } = await platformDb
    .from('projects')
    .select('id, project_code')
    .eq('id', key)
    .eq('is_deleted', false)
    .maybeSingle();
  if (error && error.code !== 'PGRST116') {
    console.warn('resolveProjectRouteKeyFromId:', error.message);
  }
  if (!data) return key;
  const code = data.project_code != null && String(data.project_code).trim() !== ''
    ? String(data.project_code).trim()
    : null;
  return code || data.id || key;
}
