/**
 * v1373 — Simulator for training buyers: server calls (SQL v1742) and pure helpers.
 * Every call takes the Simulator's database client (useAppConfig().db = simDb), so sim.tb_* functions are called.
 * The functions answer { ok: false, reason } instead of raising; `unwrap` turns that into an Error with a plain message.
 * The pure helpers below (labels, links, bulk rows, templates, competence, checkout payload) are unit-tested.
 */
import { withTimeout } from '../utils/asyncUtils.js'
import { buildCsvTemplate, buildExcelTemplate, buildJsonTemplate, downloadBlob } from '../bulkImport/templateBuilder.js'
import { parseCsvText } from '../utils/importMapping.js'

const RPC_TIMEOUT_MS = 30000
export const MODULE_CODE = 'sim_training_buyers'
export const TRAINING_BASE = '/simulator/practice-training-team'
export const MAX_BULK_ROWS = 500

export const REASON_TEXT = {
  not_signed_in: 'Please sign in again.',
  not_found: 'This item could not be found, or you cannot see it.',
  module_off: 'Simulator training teams are not switched on yet.',
  not_allowed: 'Only the team owner can do this.',
  team_not_active: 'This team is not active (its paid period has ended). Renew it to make changes.',
  team_ended: 'This team has ended. Buy a new team to continue.',
  email_invalid: 'Enter a valid email address.',
  name_invalid: 'Enter a name of up to 120 characters.',
  owner_is_instructor: 'The team owner is always an instructor, so you do not need to add yourself.',
  already_instructor: 'This person is already an instructor on the team.',
  invite_invalid: 'This invitation link is not valid any more. Ask the team owner for a new one.',
  invite_used: 'This invitation has already been accepted by someone else.',
  rows_empty: 'There are no rows to invite.',
  too_many_rows: `Upload at most ${MAX_BULK_ROWS} rows at a time.`,
  rows_invalid: 'Some rows have problems. Fix them and check again.',
  duplicate_in_file: 'This email appears more than once in the file.',
  already_on_team: 'This person already has a seat on the team.',
  cohort_unknown: 'Choose cohorts of this team.',
  no_seats_left: 'There are no seats left. Add seats first.',
  seat_not_invited: 'This seat has already been claimed or revoked.',
  description_too_long: 'Keep the description to 1,000 characters.',
  dates_invalid: 'Check the dates: the end cannot be before the start.',
  name_taken: 'Another cohort on this team already has this name.',
  seat_unknown: 'Choose learners who hold a seat on this team.',
  instructor_unknown: 'Choose instructors of this team.',
  title_invalid: 'Enter a title of up to 160 characters.',
  instructions_too_long: 'Keep the instructions to 2,000 characters.',
  kind_invalid: 'Choose a learning path or a scenario.',
  value_invalid: 'Check the values entered.',
  path_unknown: 'Choose a learning path.',
  scenario_unknown: 'Choose a scenario.',
  pass_mark_invalid: 'The pass mark must be between 1 and 100.',
  due_in_past: 'The due date cannot be in the past.',
  already_decided: 'This request has already been decided.',
  comment_required: 'A comment is required with your decision.',
  comment_too_long: 'Keep the comment to 2,000 characters.',
  own_request: 'You cannot confirm your own certificate.',
  decision_required: 'Choose Confirm or Return.',
  template_unknown: 'This certificate is no longer offered.',
  already_revoked: 'This certificate has already been revoked.',
  reason_required: 'Give a reason.',
  reason_too_long: 'Keep the reason to 2,000 characters.',
  action_invalid: 'Choose buy, renew or add seats.',
  cycle_invalid: 'Choose monthly or yearly.',
  seats_invalid: 'Enter a number of seats between 1 and 5,000.',
  below_minimum: 'A new team needs more seats.',
  price_not_set: 'Team seats cannot be bought yet. Please contact support.',
}

export function reasonText(reason, result = {}) {
  if (reason === 'below_minimum' && result.min_seats) return `A new team needs at least ${result.min_seats} seats.`
  return REASON_TEXT[reason] || 'Something went wrong. Please try again.'
}

/** Throws a plain Error for { ok: false } answers; returns the answer otherwise. */
export function unwrap(result) {
  if (result && result.ok === false) {
    throw Object.assign(new Error(reasonText(result.reason, result)), { reason: result.reason, result })
  }
  return result
}

async function rpc(db, fn, args = {}) {
  const { data, error } = await withTimeout(db.rpc(fn, args), RPC_TIMEOUT_MS, `${fn} took too long`)
  if (error) throw Object.assign(new Error(error.message || 'Request failed'), { code: error.code, details: error })
  return unwrap(data)
}

// Teams, instructors, seats (T1, T2, T15)
export const getMyTeams = (db) => rpc(db, 'tb_my_teams')
export const getTeam = (db, teamId) => rpc(db, 'tb_team_get', { p_team: teamId })
export const renameTeam = (db, teamId, name) => rpc(db, 'tb_team_rename', { p_team: teamId, p_name: name })
export const inviteInstructor = (db, teamId, email, name) => rpc(db, 'tb_instructor_invite', { p_team: teamId, p_email: email, p_name: name || null })
export const getInstructorInvite = (db, token) => rpc(db, 'tb_instructor_invite_info', { p_token: token })
export const acceptInstructor = (db, token) => rpc(db, 'tb_instructor_accept', { p_token: token })
export const removeInstructor = (db, id) => rpc(db, 'tb_instructor_remove', { p_instructor: id })
export const inviteLearner = (db, teamId, email, name, cohortIds = []) =>
  rpc(db, 'tb_invite', { p_team: teamId, p_email: email, p_name: name || null, p_cohort_ids: cohortIds.length ? cohortIds : null })
export const inviteBulk = (db, teamId, rows, apply) => {
  // A check answers ok:false with per-row problems: return it rather than throwing.
  return withTimeout(db.rpc('tb_invite_bulk', { p_team: teamId, p_rows: rows, p_apply: !!apply }), RPC_TIMEOUT_MS, 'tb_invite_bulk took too long')
    .then(({ data, error }) => {
      if (error) throw Object.assign(new Error(error.message || 'Request failed'), { code: error.code })
      if (data?.ok === false && data.reason !== 'rows_invalid') unwrap(data)
      return data
    })
}
export const resendInvite = (db, seatId) => rpc(db, 'tb_invite_resend', { p_seat: seatId })
export const revokeSeat = (db, seatId) => rpc(db, 'tb_seat_revoke', { p_seat: seatId })

// Cohorts (T3)
export const saveCohort = (db, teamId, cohortId, payload) => rpc(db, 'tb_cohort_save', { p_team: teamId, p_cohort: cohortId || null, p_payload: payload })
export const getCohort = (db, ref) => rpc(db, 'tb_cohort_get', { p_ref: ref })
export const deleteCohort = (db, id) => rpc(db, 'tb_cohort_delete', { p_cohort: id })

// Learners (T4, T6)
export const getLearners = (db, teamId, cohortId = null) => rpc(db, 'tb_learners', { p_team: teamId, p_cohort: cohortId })
export const getLearner = (db, seatId, role = null) => rpc(db, 'tb_learner_detail', { p_seat: seatId, p_role: role })

// Assignments (T5)
export const saveAssignment = (db, id, payload) => rpc(db, 'tb_assignment_save', { p_assignment: id || null, p_payload: payload })
export const getAssignment = (db, ref) => rpc(db, 'tb_assignment_get', { p_ref: ref })
export const deleteAssignment = (db, id) => rpc(db, 'tb_assignment_delete', { p_assignment: id })
export const getAssignmentOptions = (db) => rpc(db, 'tb_assignment_options')

// The learner's own view and certificates (T4, T7, T8)
export const getMyTraining = (db, role = null) => rpc(db, 'tb_my_training', { p_role: role })
export const decideCertificate = (db, requestId, approve, comment) =>
  rpc(db, 'tb_certificate_decide', { p_request: requestId, p_approve: approve, p_comment: comment })
export const revokeCertificate = (db, certificateId, reason) => rpc(db, 'tb_certificate_revoke', { p_certificate: certificateId, p_reason: reason })
export const getMyCertificate = (db, number) => rpc(db, 'tb_my_certificate', { p_number: number })
/** Public verification (no sign-in): answers { ok, certificate } or throws not_found. */
export const verifyCertificate = (db, number) => rpc(db, 'tb_verify_certificate', { p_number: number })

// Buying (T9, T9a)
export const getPriceQuote = (db, action, seats, cycle, teamId = null) =>
  rpc(db, 'tb_price_quote', { p_action: action, p_seats: seats ?? null, p_cycle: cycle || null, p_team: teamId })

// ── Links (rule 16.1: display IDs in addresses) ─────────────────────────────
export const teamPath = (tab = null) => (tab ? `${TRAINING_BASE}?tab=${encodeURIComponent(tab)}` : TRAINING_BASE)
export const cohortPath = (ref) => `${TRAINING_BASE}/cohorts/${encodeURIComponent(ref)}`
export const cohortEditPath = (ref) => `${cohortPath(ref)}/edit`
export const cohortCreatePath = (teamId) => `${TRAINING_BASE}/cohorts/new?team=${encodeURIComponent(teamId)}`
export const assignmentPath = (ref) => `${TRAINING_BASE}/assignments/${encodeURIComponent(ref)}`
export const assignmentEditPath = (ref) => `${assignmentPath(ref)}/edit`
export const assignmentCreatePath = (cohortRef) => `${TRAINING_BASE}/assignments/new?cohort=${encodeURIComponent(cohortRef)}`
export const learnerPath = (seatId) => `${TRAINING_BASE}/learners/${encodeURIComponent(seatId)}`
export const buyPath = (action = 'buy', teamId = null) =>
  `${TRAINING_BASE}/buy${action !== 'buy' ? `?action=${encodeURIComponent(action)}&team=${encodeURIComponent(teamId)}` : ''}`
export const bulkInvitePath = (teamId) => `${TRAINING_BASE}/invite?team=${encodeURIComponent(teamId)}`
export const myTrainingPath = () => `${TRAINING_BASE}/my`
export const verifyPath = (number) => `/verify/${encodeURIComponent(number)}`
export function verifyUrl(number, origin = typeof window !== 'undefined' ? window.location.origin : '') {
  return `${String(origin || '').replace(/\/$/, '')}${verifyPath(number)}`
}

// ── Labels ──────────────────────────────────────────────────────────────────
export const LEVEL_LABELS = { advanced: 'Advanced', competent: 'Competent', developing: 'Developing', beginning: 'Beginning', not_rated: 'Not rated yet' }
export const LEVEL_TONES = { advanced: 'green', competent: 'blue', developing: 'amber', beginning: 'red', not_rated: 'grey' }
export const ASSIGNMENT_STATUS = { done: 'Done', overdue: 'Overdue', due_soon: 'Due soon', open: 'Not started', not_joined: 'Has not joined yet' }
export const ASSIGNMENT_TONES = { done: 'green', overdue: 'red', due_soon: 'amber', open: 'grey', not_joined: 'grey' }
export const SEAT_STATUS = { invited: 'Invited', claimed: 'Active', revoked: 'Revoked' }
export const SEAT_TONES = { invited: 'amber', claimed: 'green', revoked: 'grey' }
export const TEAM_STATUS = { active: 'Active', grace: 'Read-only (renew to continue)', ended: 'Ended', cancelled: 'Cancelled', expired: 'Expired', past_due: 'Payment due' }
export const ROLE_LABELS = {
  project_manager: 'Project Manager', programme_manager: 'Programme Manager', portfolio_manager: 'Portfolio Manager',
  pmo_analyst: 'PMO Analyst', project_coordinator: 'Project Coordinator', team_lead: 'Team Lead', team_member: 'Team Member',
}
export const roleLabel = (role) => ROLE_LABELS[role] || String(role || '').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
export const levelLabel = (level) => LEVEL_LABELS[level] || LEVEL_LABELS.not_rated
export const KIND_LABELS = { path: 'Learning path', scenario: 'Scenario' }
export const PAYMENT_ACTIONS = { buy: 'Bought', renew: 'Renewed', add_seats: 'Added seats', admin_adjust: 'Adjusted by support' }

/** One line about competence: "Competent overall (AI Assessor)" etc. */
export function competenceSummary(competence) {
  if (!competence || competence.method === 'none') return 'No finished practice runs yet.'
  if (competence.method === 'score') {
    const best = competence.best_score == null ? '—' : `${Math.round(competence.best_score)}%`
    return competence.competent
      ? `Competent overall: best run score ${best} (no AI Assessor ratings yet).`
      : `Not yet competent: best run score ${best}, ${competence.score_fallback_pct}% needed (no AI Assessor ratings yet).`
  }
  return competence.competent ? 'Competent overall in every rated competency.' : 'Not yet competent in every rated competency.'
}

export const scoreText = (v) => (v === null || v === undefined || v === '' ? '—' : `${Math.round(Number(v))}%`)

// ── Bulk invite (T15, rule 71) ──────────────────────────────────────────────
export const BULK_COLUMNS = [
  { key: 'email', required: true, type: 'Email', max_length: 254, description: 'The learner\'s email address. The invitation is sent here.', sample: 'learner.one@company.example', aliases: ['e-mail', 'email address'] },
  { key: 'name', required: false, type: 'Text', max_length: 120, description: 'The learner\'s name, shown to instructors until they sign in.', sample: 'Trainee Analyst', aliases: ['full name', 'learner'] },
  { key: 'cohorts', required: false, type: 'Text', description: 'Cohort names or references, separated by ; (the cohorts must already exist on the team).', sample: 'Spring intake', aliases: ['cohort', 'class'] },
]
const ALIASES = Object.fromEntries(BULK_COLUMNS.flatMap((c) => [[c.key, c.key], ...(c.aliases || []).map((a) => [a, c.key])]))

/** Rows from a file's { headers, rows } (any header case / alias) → [{ email, name, cohorts: [] }], blank rows dropped. */
export function normaliseBulkRows(rows = []) {
  return rows
    .map((r) => {
      const out = { email: '', name: '', cohorts: [] }
      for (const [k, v] of Object.entries(r || {})) {
        const key = ALIASES[String(k).trim().toLowerCase()]
        if (!key) continue
        if (key === 'cohorts') out.cohorts = String(v ?? '').split(/[;|]/).map((s) => s.trim()).filter(Boolean)
        else out[key] = String(v ?? '').trim()
      }
      out.email = out.email.toLowerCase()
      return out
    })
    .filter((r) => r.email || r.name || r.cohorts.length)
}

/** Pasted text: one learner per line, "email" or "email, name" or "email, name, cohort; cohort". */
export function parsePastedLearners(text) {
  return normaliseBulkRows(String(text || '').split(/\r?\n/).map((line) => {
    const [email = '', name = '', ...rest] = line.split(/[,\t]/)
    return { email, name, cohorts: rest.join(';') }
  }))
}

/** Read an uploaded CSV / Excel / JSON template; JSON templates keep their rows under "rows". */
export async function readBulkFile(file) {
  const name = String(file?.name || '').toLowerCase()
  if (name.endsWith('.json')) {
    const parsed = JSON.parse(await file.text())
    const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.rows) ? parsed.rows : []
    return normaliseBulkRows(list)
  }
  if (name.endsWith('.csv') || name.endsWith('.txt')) return normaliseBulkRows(parseCsvText(await file.text()).rows)
  const { readTabularFile } = await import('../utils/importMapping.js')
  return normaliseBulkRows((await readTabularFile(file)).rows)
}

const TEMPLATE = { title: 'Training team learners', columns: BULK_COLUMNS, filenameBase: 'training_team_learners' }
export const bulkCsvTemplate = () => buildCsvTemplate(TEMPLATE)
export const bulkJsonTemplate = () => buildJsonTemplate(TEMPLATE)
export async function downloadBulkTemplate(format) {
  if (format === 'xlsx') {
    const buf = await buildExcelTemplate({ ...TEMPLATE, instructions: ['5. One learner per row. Each row uses one seat.'] })
    downloadBlob('training_team_learners_template.xlsx', new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
  } else if (format === 'json') {
    downloadBlob('training_team_learners_template.json', new Blob([bulkJsonTemplate()], { type: 'application/json' }))
  } else {
    downloadBlob('training_team_learners_template.csv', new Blob([bulkCsvTemplate()], { type: 'text/csv;charset=utf-8' }))
  }
}

// ── Buying (T9) ─────────────────────────────────────────────────────────────
/** Paynow payload for a quote. The webhook re-checks the amount against the catalogue (SQL v1742). Pure. */
export function checkoutPayload({ quote, teamId = null, teamName = null, reference, origin, supabaseUrl }) {
  return {
    amount: Number(quote.amount),
    currency: quote.currency || 'USD',
    reference,
    returnUrl: `${origin}${TRAINING_BASE}?paid=${encodeURIComponent(reference)}`,
    resultUrl: `${supabaseUrl}/functions/v1/paynow-webhook`,
    description: quote.action === 'buy'
      ? `Simulator training team — ${quote.seats} seats (${quote.billing_cycle})`
      : quote.action === 'renew' ? `Simulator training team — renewal (${quote.seats} seats)` : `Simulator training team — ${quote.seats} more seats`,
    metadata: {
      product: 'sim_team',
      type: 'sim_team',
      action: quote.action,
      seats: quote.seats,
      billing_cycle: quote.billing_cycle,
      team_id: teamId || undefined,
      team_name: teamName || undefined,
    },
  }
}

/** Starts a Paynow checkout and answers { checkoutUrl, reference }. */
export async function startTeamCheckout(db, { quote, teamId, teamName }) {
  if (!(Number(quote?.amount) > 0)) throw new Error(REASON_TEXT.price_not_set)
  const { data: session } = await db.auth.getSession()
  const token = session?.session?.access_token
  const env = import.meta.env || {}
  const supabaseUrl = env.VITE_SUPABASE_URL
  const reference = `SIMT-${Date.now()}`
  const res = await fetch(`${supabaseUrl}/functions/v1/paynow-initiate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, apikey: env.VITE_SUPABASE_ANON_KEY },
    body: JSON.stringify(checkoutPayload({ quote, teamId, teamName, reference, origin: window.location.origin, supabaseUrl })),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || !data.checkoutUrl) throw new Error(data.error || 'Could not start the payment.')
  return data
}

// ── Exports (rules 38 / 38.1) ───────────────────────────────────────────────
/** Cohort results as flat rows for ExportListMenu. */
export function learnerExportRows(learners = []) {
  return learners.map((l) => ({
    name: l.name,
    email: l.email,
    status: SEAT_STATUS[l.status] || l.status,
    cohorts: (l.cohorts || []).map((c) => c.name).join('\n'),
    runs_completed: l.runs_completed ?? 0,
    best_score: scoreText(l.best_score),
    certificates: l.certificates ?? 0,
    last_activity: l.last_activity || '',
  }))
}

/** One learner's record for ExportRecordMenu (rule 38.1): a Detail | Value table, then competencies, runs,
 * assignments and certificates as real tables. Returns { sections, record }. */
export function buildLearnerExport(detail, { date = (v) => v || '—' } = {}) {
  if (!detail) return { sections: [], record: {} }
  const seat = detail.seat || {}
  const comp = detail.competence || {}
  const list = (key, label, headers, rows, text) => ({ title: label, fields: [{ key, label, table: { headers, rows } }], text })
  const tables = [
    list('competencies', 'Competencies', ['Competency', 'Level', 'Average (1–4)', 'Ratings'],
      (comp.competencies || []).map((c) => [c.label, levelLabel(c.level), c.level_avg ?? '—', String(c.ratings ?? 0)]),
      (comp.competencies || []).map((c) => `${c.label}: ${levelLabel(c.level)}`).join('\n')),
    list('runs', 'Practice runs', ['Scenario', 'Finished', 'Score', 'AI Assessor'],
      (detail.runs || []).map((r) => [r.scenario, date(r.completed_at), scoreText(r.score), r.assessment ? scoreText(r.assessment.overall) : '—']),
      (detail.runs || []).map((r) => `${r.scenario}: ${scoreText(r.score)}`).join('\n')),
    list('assignments', 'Assignments', ['Title', 'Cohort', 'Due', 'Status'],
      (detail.assignments || []).map((a) => [a.title, a.cohort_name || '—', date(a.due_date), ASSIGNMENT_STATUS[a.status] || a.status || '—']),
      (detail.assignments || []).map((a) => `${a.title}: ${ASSIGNMENT_STATUS[a.status] || a.status || ''}`).join('\n')),
    list('certificates', 'Certificates', ['Certificate', 'Number', 'Issued', 'Status'],
      (detail.certificates || []).map((c) => [c.name, c.number, date(c.issue_date), c.status === 'revoked' ? 'Revoked' : 'Valid']),
      (detail.certificates || []).map((c) => `${c.name} (${c.number})`).join('\n')),
  ]
  const sections = [{
    title: 'Learner',
    fields: [
      { key: 'name', label: 'Name', fact: true },
      { key: 'email', label: 'Email', fact: true },
      { key: 'seat', label: 'Seat', fact: true },
      { key: 'cohorts', label: 'Cohorts', fact: true },
      { key: 'from', label: 'Results visible from', fact: true },
      { key: 'to', label: 'Results visible to', fact: true },
      { key: 'role', label: 'Role assessed', fact: true },
      { key: 'overall', label: 'Overall', fact: true },
    ],
  }, ...tables.map(({ title, fields }) => ({ title, fields }))]
  const record = {
    name: seat.name || '—',
    email: seat.email || '—',
    seat: SEAT_STATUS[seat.status] || seat.status || '—',
    cohorts: (seat.cohorts || []).map((c) => c.name).join(', ') || '—',
    from: date(detail.window?.from),
    to: detail.window?.to ? date(detail.window.to) : 'Now',
    role: roleLabel(detail.competence_role),
    overall: competenceSummary(comp),
    ...Object.fromEntries(tables.map((t) => [t.fields[0].key, t.text])),
  }
  return { sections, record }
}

/** QR code for a certificate's verification address as a PNG data URL (qrcode, MIT). */
export async function certificateQrDataUrl(number, origin) {
  const QRCode = (await import('qrcode')).default
  return QRCode.toDataURL(verifyUrl(number, origin), { margin: 1, width: 240, errorCorrectionLevel: 'M' })
}
