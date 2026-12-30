/**
 * v1368 — Simulator practice benefits (sim.practice_benefits): the Benefits Register's records.
 * Replaces the old copy of the Platform benefits service, which read public.benefits from the Simulator.
 * Row-level security limits rows to the learner's visible practice projects (SQL v1705). The benefit code is
 * assigned by the Admin ID rule (Admin SQL v286) — inserts leave it blank (rule 16.2).
 */
import { simDb } from '../supabase/supabaseClient'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const PRACTICE_BENEFIT_FIELDS = [
  'practice_project_id', 'benefit_name', 'benefit_description', 'benefit_category', 'benefit_type', 'measurement_unit',
  'baseline_value', 'target_value', 'benefit_status', 'owner_user_id', 'tracking_frequency', 'expected_realization_date',
]

export const CATEGORY_OPTIONS = [
  { value: 'financial', label: 'Financial' },
  { value: 'operational', label: 'Operational' },
  { value: 'strategic', label: 'Strategic' },
  { value: 'compliance', label: 'Compliance' },
  { value: 'customer', label: 'Customer' },
  { value: 'employee', label: 'Employee' },
  { value: 'technology', label: 'Technology' },
  { value: 'environmental', label: 'Environmental' },
]

export const TYPE_OPTIONS = [
  { value: 'quantifiable', label: 'Quantifiable' },
  { value: 'qualitative', label: 'Qualitative' },
  { value: 'intangible', label: 'Intangible' },
]

export const STATUS_OPTIONS = [
  { value: 'identified', label: 'Identified' },
  { value: 'planned', label: 'Planned' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'realized', label: 'Realised' },
  { value: 'partially_realized', label: 'Partly realised' },
  { value: 'lost', label: 'Not realised' },
  { value: 'cancelled', label: 'Cancelled' },
]

export const FREQUENCY_OPTIONS = [
  { value: 'weekly', label: 'Every week' },
  { value: 'monthly', label: 'Every month' },
  { value: 'quarterly', label: 'Every quarter' },
  { value: 'annually', label: 'Every year' },
  { value: 'on_demand', label: 'Only when asked' },
]

export function emptyPracticeBenefit(projectId = '') {
  return {
    practice_project_id: projectId,
    benefit_name: '',
    benefit_description: '',
    benefit_category: 'financial',
    benefit_type: 'quantifiable',
    measurement_unit: '',
    baseline_value: null,
    target_value: null,
    benefit_status: 'identified',
    owner_user_id: '',
    tracking_frequency: 'monthly',
    expected_realization_date: '',
  }
}

/** '' when fine, else the message. */
export function validatePracticeBenefit(v) {
  if (!v?.practice_project_id) return 'Choose the practice project.'
  const name = String(v.benefit_name || '').trim()
  if (!name) return 'Enter the benefit name.'
  if (name.length > 200) return 'Keep the name to 200 characters.'
  if (String(v.measurement_unit || '').length > 50) return 'Keep the unit to 50 characters.'
  return ''
}

function toRow(v) {
  const out = {}
  for (const k of PRACTICE_BENEFIT_FIELDS) {
    const val = v[k]
    out[k] = val === '' || val === undefined ? null : val
  }
  out.benefit_name = String(v.benefit_name || '').trim()
  return out
}

export async function listPracticeProjects() {
  const { data, error } = await simDb
    .from('practice_projects')
    .select('id, project_name, project_code, practice_code, user_id, created_at')
    .order('project_name', { ascending: true })
  if (error) throw new Error(error.message)
  return data || []
}

export async function listPracticeBenefits() {
  const { data, error } = await simDb
    .from('practice_benefits')
    .select('*, practice_projects(project_name, project_code, practice_code)')
    .eq('is_deleted', false)
    .order('benefit_name', { ascending: true })
    .order('created_at', { ascending: true })
  if (error) throw new Error(error.message)
  return data || []
}

/** By benefit code (rule 16.1) or UUID. */
export async function getPracticeBenefit(ref) {
  const col = UUID_RE.test(String(ref || '')) ? 'id' : 'benefit_code'
  const { data, error } = await simDb
    .from('practice_benefits')
    .select('*, practice_projects(project_name, project_code, practice_code)')
    .eq(col, ref)
    .eq('is_deleted', false)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return data
}

export async function createPracticeBenefit(values) {
  const problem = validatePracticeBenefit(values)
  if (problem) throw new Error(problem)
  const { data: { user } } = await simDb.auth.getUser()
  const row = { ...toRow(values), benefit_code: '', user_id: user?.id, created_by: user?.id, updated_by: user?.id }
  if (!row.owner_user_id) row.owner_user_id = user?.id || null
  const { data, error } = await simDb.from('practice_benefits').insert(row).select('id').single()
  if (error) throw new Error(error.message)
  // The display ID is set by an AFTER INSERT trigger; read it back.
  return getPracticeBenefit(data.id)
}

export async function updatePracticeBenefit(id, values) {
  const problem = validatePracticeBenefit(values)
  if (problem) throw new Error(problem)
  const { data: { user } } = await simDb.auth.getUser()
  const { error } = await simDb.from('practice_benefits').update({ ...toRow(values), updated_by: user?.id }).eq('id', id)
  if (error) throw new Error(error.message)
  return getPracticeBenefit(id)
}

export async function deletePracticeBenefit(id) {
  const { data: { user } } = await simDb.auth.getUser()
  const { error } = await simDb
    .from('practice_benefits')
    .update({ is_deleted: true, deleted_at: new Date().toISOString(), deleted_by: user?.id })
    .eq('id', id)
  if (error) throw new Error(error.message)
}
