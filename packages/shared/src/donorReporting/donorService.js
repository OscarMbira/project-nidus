/**
 * v1372 — Donor and grant reporting pack: server calls (SQL v1733). Every call takes the app's database client
 * (useAppConfig().db: platformDb for Platform, simDb for the Simulator); the same donor_* functions exist in both
 * schemas, except publishing to a portal and organisation settings (Platform only).
 * The functions answer { ok: false, reason } instead of raising; `unwrap` turns that into an Error with a plain message.
 * The pure helpers below (labels, links, export shape, workbook sheets) are unit-tested.
 */
import { withTimeout } from '../utils/asyncUtils.js'

const RPC_TIMEOUT_MS = 30000
export const MODULE_CODE = 'donor_reporting'
export const ANNEX_BUCKET = 'donor-report-annexes'
export const MAX_ANNEX_BYTES = 25 * 1024 * 1024
export const MAX_ANNEXES = 20

export const REASON_TEXT = {
  not_signed_in: 'Please sign in again.',
  not_found: 'This item could not be found. It may have been removed.',
  module_off: 'Donor and grant reporting is not switched on for your organisation.',
  not_allowed: 'Only the project manager or a PMO admin can do this.',
  not_allowed_pmo: 'Only a PMO admin of the organisation can do this.',
  grant_invalid: 'Choose a grant from this project\'s Grant Register.',
  already_set_up: 'This grant is already set up for donor reporting.',
  template_invalid: 'Choose a report template.',
  currency_invalid: 'Enter currencies as three-letter codes, for example USD or EUR.',
  person_invalid: 'Choose people who are on this project.',
  dates_invalid: 'Check the grant dates: the end must be after the start, within ten years.',
  first_period_invalid: 'The first reporting period must start within the grant dates.',
  indicator_invalid: 'Choose indicators from this project\'s Results Framework.',
  period_reported: 'This period is already reported.',
  due_invalid: 'The due date cannot be before the end of the period.',
  not_draft: 'This report is no longer a draft, so it cannot be changed.',
  value_invalid: 'Enter numbers only for indicator values.',
  amount_invalid: 'Enter spending as a number of 0 or more.',
  people_invalid: 'Enter the number of people as whole numbers.',
  rate_invalid: 'Enter the exchange rate as a number greater than 0.',
  comment_too_long: 'Keep the comment to 2,000 characters.',
  note_too_long: 'Keep the note to 1,000 characters.',
  text_too_long: 'Keep each section to 10,000 characters.',
  file_invalid: 'The file could not be attached. Upload it again.',
  too_many_files: `A report can have at most ${MAX_ANNEXES} annexes.`,
  incomplete: 'The report is not complete yet.',
  practice_auto: 'In the Simulator the practice donor checks the report when you submit it.',
  decision_invalid: 'Choose Approve or Return.',
  justification_required: 'A comment is required with your decision.',
  not_submitted: 'This report is not waiting for sign-off.',
  not_finance_approver: 'Only the grant\'s finance approver or a PMO admin can give the finance sign-off.',
  already_decided: 'This sign-off has already been given.',
  same_person: 'The same person cannot give both sign-offs. Ask the other approver.',
  not_approved: 'Only an approved report can do this.',
  reason_required: 'Give a reason for the correction.',
  correction_open: 'A correction of this report is already open.',
  template_locked: 'This template cannot be changed here. Copy it to make your own.',
  template_in_use: 'This template is used by a grant. Choose another template for that grant first.',
  name_required: 'Enter a name.',
  name_too_long: 'Keep the name to 120 characters.',
  frequency_invalid: 'Reports can be every 1 to 12 months.',
  due_days_invalid: 'Days to submit must be between 1 and 120.',
  sections_invalid: 'Check the sections: each needs a name, and results, financial, people reached, risks, summary and annexes can appear once.',
  portal_module_off: 'The client and donor portal is not switched on for your organisation.',
  portal_invalid: 'Choose an active portal of this project.',
  already_published: 'This report is already on that portal.',
  reminder_days_out_of_range: 'Reminder days must be between 1 and 60.',
  threshold_out_of_range: 'The spending note threshold must be between 1 and 100 percent.',
  due_days_out_of_range: 'Days to submit must be between 1 and 120.',
}

export function reasonText(reason) {
  return REASON_TEXT[reason] || 'Something went wrong. Please try again.'
}

/** Throws a plain Error for { ok: false } answers (with `problems` when a report is incomplete); returns the answer otherwise. */
export function unwrap(result) {
  if (result && result.ok === false) {
    const problems = Array.isArray(result.problems) ? result.problems : []
    const message = problems.length ? `${reasonText(result.reason)} ${problems.join(' ')}` : reasonText(result.reason)
    throw Object.assign(new Error(message), { reason: result.reason, problems, result })
  }
  return result
}

async function rpc(db, fn, args = {}) {
  const { data, error } = await withTimeout(db.rpc(fn, args), RPC_TIMEOUT_MS, `${fn} took too long`)
  if (error) throw Object.assign(new Error(error.message || 'Request failed'), { code: error.code, details: error })
  return unwrap(data)
}

// Projects and grant set-up (R1, R4, R9)
export const getMyProjects = async (db) => (await rpc(db, 'donor_my_projects'))?.projects || []
export const getProjectState = (db, projectId) => rpc(db, 'donor_project_state', { p_project: projectId })
export const getSetup = (db, projectId, key = null) => rpc(db, 'donor_setup_get', { p_project: projectId, p_key: key })
export const saveSetup = (db, projectId, setupId, payload) => rpc(db, 'donor_setup_save', { p_project: projectId, p_setup: setupId || null, p_payload: payload })
export const movePeriodDue = (db, periodId, due) => rpc(db, 'donor_period_move_due', { p_period: periodId, p_due: due })

// Reports (R2, R3, R6, R7, R8)
export const startReport = (db, periodId) => rpc(db, 'donor_report_start', { p_period: periodId })
export const getReport = (db, ref) => rpc(db, 'donor_report_get', { p_ref: ref })
export const saveReport = (db, reportId, payload) => rpc(db, 'donor_report_save', { p_report: reportId, p_payload: payload })
export const addAnnex = (db, reportId, file) => rpc(db, 'donor_report_annex_add', { p_report: reportId, p_file: file })
export const removeAnnex = (db, annexId) => rpc(db, 'donor_report_annex_remove', { p_annex: annexId })
export const submitReport = (db, reportId) => rpc(db, 'donor_report_submit', { p_report: reportId })
export const decideReport = (db, reportId, kind, decision, justification) =>
  rpc(db, 'donor_report_decide', { p_report: reportId, p_kind: kind, p_decision: decision, p_justification: justification })
export const openCorrection = (db, reportId, reason) => rpc(db, 'donor_report_open_correction', { p_report: reportId, p_reason: reason })

// Templates (R5)
export const listTemplates = (db) => rpc(db, 'donor_template_list')
export const getTemplate = (db, id) => rpc(db, 'donor_template_get', { p_id: id })
export const saveTemplate = (db, id, payload) => rpc(db, 'donor_template_save', { p_id: id || null, p_payload: payload })
export const copyTemplate = (db, id, name = null) => rpc(db, 'donor_template_copy', { p_id: id, p_name: name })
export const deleteTemplate = (db, id) => rpc(db, 'donor_template_delete', { p_id: id })

// Oversight (R13)
export const getOverview = (db) => rpc(db, 'donor_overview')

// Platform only (R10, R15)
export const publishToPortal = (db, reportId, portalId) => rpc(db, 'donor_publish_to_portal', { p_report: reportId, p_portal: portalId })
export const getSettings = (db) => rpc(db, 'donor_reporting_settings_get')
export const setSettings = (db, values) => rpc(db, 'donor_reporting_settings_set', { p_values: values })

// ── Links ────────────────────────────────────────────────────────────────────
export function donorBase(app) {
  return app === 'simulator' ? '/simulator/practice-donor-reports' : '/pm/reporting/donor-reports'
}
export function templatesBase(app) {
  return app === 'simulator' ? '/simulator/practice-donor-report-templates' : '/pmo/admin/donor-report-templates'
}
/**
 * One report's page. Platform reports sit outside /pm/* so a PMO admin who is the finance approver can open them
 * (/pm/* is closed to PMO-only roles); /pm/reporting/donor-reports/:ref still works for old links.
 */
export function reportBase(app) {
  return app === 'simulator' ? '/simulator/practice-donor-reports' : '/donor-reports'
}
export function reportPath(app, ref) {
  return `${reportBase(app)}/${encodeURIComponent(ref)}`
}

// ── Annex files ──────────────────────────────────────────────────────────────
/** Storage folder of a report's annexes: <platform|simulator>/<project>/<report>/ (SQL v1732 policies, v1733 check). */
export function annexFolder(app, projectId, reportId) {
  return `${app === 'simulator' ? 'simulator' : 'platform'}/${projectId}/${reportId}/`
}

export function safeFileName(name) {
  const base = String(name || 'file').normalize('NFKD').replace(/[^\w.-]+/g, '-').replace(/-+/g, '-').replace(/-\./g, '.').replace(/^[-.]+|[-.]+$/g, '')
  return (base || 'file').slice(-120)
}

/** Uploads one annex and records it on the report. */
export async function uploadAnnex(db, app, projectId, reportId, file) {
  if (!file) throw new Error('Choose a file.')
  if (file.size > MAX_ANNEX_BYTES) throw new Error(`${file.name} is larger than 25 MB.`)
  const path = `${annexFolder(app, projectId, reportId)}${Date.now().toString(36)}-${safeFileName(file.name)}`
  const { error } = await db.storage.from(ANNEX_BUCKET).upload(path, file, { contentType: file.type || undefined, upsert: false })
  if (error) throw new Error(error.message || `${file.name} could not be uploaded.`)
  return addAnnex(db, reportId, { bucket: ANNEX_BUCKET, path, name: file.name, mime_type: file.type || null, size: file.size })
}

/** Removes an annex from the report, then its file (a file left behind is harmless: nothing links to it). */
export async function deleteAnnex(db, annexId) {
  const res = await removeAnnex(db, annexId)
  if (res?.path) await db.storage.from(res.bucket || ANNEX_BUCKET).remove([res.path]).catch(() => {})
  return res
}

export async function annexLink(db, path, download = null) {
  const { data, error } = await db.storage.from(ANNEX_BUCKET).createSignedUrl(path, 300, download ? { download } : undefined)
  if (error || !data?.signedUrl) throw new Error(error?.message || 'The file link could not be made.')
  return data.signedUrl
}

// ── Labels ───────────────────────────────────────────────────────────────────
export const STATUS_LABELS = { draft: 'Draft', submitted: 'Waiting for sign-off', approved: 'Approved', superseded: 'Replaced by a correction' }
export const STATUS_TONES = { draft: 'grey', returned: 'red', submitted: 'amber', approved: 'green', superseded: 'grey', overdue: 'red', due: 'amber', not_started: 'blue' }

/** Status of a report (or of its row in a list): Returned when a draft came back from a sign-off. */
export function reportStatus(report) {
  if (!report) return { key: 'not_started', label: 'Not started' }
  const returned = report.returned || (report.status === 'draft' && Boolean(report.returned_at))
  if (returned) return { key: 'returned', label: 'Returned' }
  return { key: report.status, label: STATUS_LABELS[report.status] || report.status }
}

/** Status of a reporting period row of the calendar. */
export function periodStatus(row) {
  if (row?.period_status === 'reported') return { key: 'approved', label: 'Reported' }
  if (row?.report) return reportStatus(row.report)
  if (row?.overdue) return { key: 'overdue', label: 'Overdue' }
  return { key: 'not_started', label: 'Not started' }
}

export const ROLLUP_LABELS = { sum: 'Add up each period', latest: 'Latest value' }
export const SECTION_KINDS = [
  { value: 'summary', label: 'Summary (written)' },
  { value: 'results', label: 'Results against indicators' },
  { value: 'financial', label: 'Financial report by budget line' },
  { value: 'beneficiaries', label: 'People reached' },
  { value: 'risks', label: 'Risks' },
  { value: 'narrative', label: 'Written section' },
  { value: 'annexes', label: 'Annexes' },
]
export const SINGLE_KINDS = ['summary', 'results', 'financial', 'beneficiaries', 'risks', 'annexes']

/** A section key from its label: lower case letters, digits and underscores, starting with a letter. */
export function sectionKey(label, taken = []) {
  let base = String(label || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 34)
  if (!/^[a-z]/.test(base)) base = `section_${base}`.replace(/_+$/, '')
  let key = base
  let n = 2
  while (taken.includes(key)) key = `${base}_${n++}`
  return key
}

/** Problems with a template's sections before saving (the server checks the same). */
export function sectionProblems(sections = []) {
  const out = []
  if (!sections.length) out.push('Add at least one section.')
  if (sections.some((s) => !String(s.label || '').trim())) out.push('Every section needs a name.')
  const counts = {}
  sections.forEach((s) => { counts[s.kind] = (counts[s.kind] || 0) + 1 })
  SINGLE_KINDS.filter((k) => counts[k] > 1).forEach((k) => {
    out.push(`${SECTION_KINDS.find((x) => x.value === k)?.label || k} can appear only once.`)
  })
  return out
}

// ── Numbers ──────────────────────────────────────────────────────────────────
/** "1,234.5" style text, or '—' for an empty value. */
export function num(value, decimals = 2) {
  if (value === null || value === undefined || value === '') return '—'
  const n = Number(value)
  if (!Number.isFinite(n)) return '—'
  return n.toLocaleString('en-GB', { minimumFractionDigits: 0, maximumFractionDigits: decimals })
}
export const pct = (value) => (value === null || value === undefined ? '—' : `${num(value, 1)}%`)

/** A text box value as a number for the server: '' stays empty; grouping and spaces are dropped. */
export function toNumberText(value) {
  if (value === null || value === undefined) return ''
  return String(value).replace(/[\s,]/g, '')
}

// ── Export (rule 38 / 38.1) ──────────────────────────────────────────────────
function periodText(model, date) {
  const p = model?.period || {}
  return `Period ${p.number ?? ''}: ${date(p.start)} to ${date(p.end)}`
}

/** Sections and record for ExportRecordMenu: single values in a Detail | Value table, results and spending as tables. */
export function buildDonorReportExport(model, { date = (v) => v || '—' } = {}) {
  if (!model) return { sections: [], record: {} }
  const gc = model.setup?.grant_currency || ''
  const sc = model.setup?.spending_currency || ''
  const indicators = model.indicators || []
  const spend = model.spend || []
  const b = model.beneficiaries || {}
  const sections = [{
    title: 'Report',
    fields: [
      { key: 'reference', label: 'ID', fact: true },
      { key: 'grant', label: 'Grant', fact: true },
      { key: 'donor', label: 'Donor', fact: true },
      { key: 'project', label: 'Project', fact: true },
      { key: 'period', label: 'Period', fact: true },
      { key: 'due', label: 'Due', fact: true },
      { key: 'status', label: 'Status', fact: true },
      { key: 'version', label: 'Version', fact: true },
    ],
  }]
  for (const s of model.sections || []) {
    if (s.kind === 'summary' || s.kind === 'narrative') {
      sections.push({ title: s.label, fields: [{ key: `n_${s.key}`, label: s.label }] })
    } else if (s.kind === 'results') {
      sections.push({
        title: s.label,
        fields: [{
          key: 'indicators',
          label: 'Indicators',
          table: {
            headers: ['Indicator', 'Unit', 'Baseline', 'Target', 'This period', 'To date', 'Achieved', 'Comment'],
            rows: indicators.map((i) => [[i.code, i.name].filter(Boolean).join(' '), i.unit || '', num(i.baseline), num(i.target), num(i.period_value), num(i.to_date), pct(i.achieved_pct), i.comment || '']),
          },
        }],
      })
    } else if (s.kind === 'financial') {
      sections.push({
        title: s.label,
        fields: [
          { key: 'rate', label: `Exchange rate (${sc} per ${gc})`, fact: true },
          { key: 'spend_total', label: `Spent this period (${gc})`, fact: true },
          {
            key: 'spend',
            label: 'Budget lines',
            table: {
              headers: ['Budget line', `Budget (${gc})`, `This period (${sc})`, `This period (${gc})`, `To date (${gc})`, 'Spent', 'Note'],
              rows: spend.map((l) => [l.line_name, num(l.budget), num(l.period_spend), num(l.period_spend_grant), num(l.to_date), pct(l.pct_spent), l.variance_note || '']),
            },
          },
        ],
      })
    } else if (s.kind === 'beneficiaries') {
      sections.push({
        title: s.label,
        fields: [
          { key: 'b_women', label: 'Women', fact: true },
          { key: 'b_men', label: 'Men', fact: true },
          { key: 'b_girls', label: 'Girls', fact: true },
          { key: 'b_boys', label: 'Boys', fact: true },
          { key: 'b_total', label: 'Total', fact: true },
          { key: 'b_disability', label: 'Of whom with a disability', fact: true },
        ],
      })
    } else if (s.kind === 'risks') {
      sections.push({
        title: s.label,
        fields: [{
          key: 'risks',
          label: 'Risks',
          table: { headers: ['Risk', 'Rating', 'Note for the donor'], rows: (model.risks || []).map((r) => [[r.code, r.title].filter(Boolean).join(' '), r.level || num(r.score, 0), r.note || '']) },
        }],
      })
    } else if (s.kind === 'annexes') {
      sections.push({ title: s.label, fields: [{ key: 'annexes', label: 'Annexes' }] })
    }
  }
  const record = {
    reference: model.reference || '',
    grant: [model.grant?.display_id, model.grant?.title].filter(Boolean).join(' '),
    donor: model.grant?.donor || '',
    project: [model.project?.code, model.project?.name].filter(Boolean).join(' '),
    period: periodText(model, date),
    due: date(model.period?.due),
    status: reportStatus(model).label,
    version: String(model.version ?? 1),
    rate: model.rate === null || model.rate === undefined ? '—' : num(model.rate, 6),
    spend_total: num(model.spend_totals?.period_spend_grant),
    indicators: indicators.map((i) => `${i.name}: ${num(i.period_value)} this period, ${num(i.to_date)} to date`).join('\n'),
    spend: spend.map((l) => `${l.line_name}: ${num(l.period_spend)} ${sc}`).join('\n'),
    b_women: num(b.women, 0), b_men: num(b.men, 0), b_girls: num(b.girls, 0), b_boys: num(b.boys, 0), b_total: num(b.total, 0), b_disability: num(b.disability, 0),
    risks: (model.risks || []).map((r) => `${r.title}${r.note ? `: ${r.note}` : ''}`).join('\n'),
    annexes: (model.annexes || []).map((a) => a.name).join('\n'),
  }
  for (const s of model.sections || []) {
    if (s.kind === 'summary' || s.kind === 'narrative') record[`n_${s.key}`] = model.narratives?.[s.key] || ''
  }
  return { sections, record }
}

/** Sheets of the donor workbook (R10): Summary, Results, Financial, People reached — arrays of rows. */
export function donorWorkbookSheets(model, { date = (v) => v || '' } = {}) {
  if (!model) return []
  const gc = model.setup?.grant_currency || ''
  const sc = model.setup?.spending_currency || ''
  const b = model.beneficiaries || {}
  const n = (v) => (v === null || v === undefined || v === '' ? '' : Number(v))
  return [
    {
      name: 'Summary',
      rows: [
        ['Detail', 'Value'],
        ['Report', model.reference || ''],
        ['Grant', [model.grant?.display_id, model.grant?.title].filter(Boolean).join(' ')],
        ['Donor', model.grant?.donor || ''],
        ['Project', [model.project?.code, model.project?.name].filter(Boolean).join(' ')],
        ['Period', periodText(model, date)],
        ['Due', date(model.period?.due)],
        ['Status', reportStatus(model).label],
        ['Version', model.version ?? 1],
        [`Exchange rate (${sc} per ${gc})`, n(model.rate)],
      ],
    },
    {
      name: 'Results',
      rows: [
        ['Code', 'Indicator', 'Unit', 'Baseline', 'Target', 'This period', 'To date', 'Achieved %', 'Comment'],
        ...(model.indicators || []).map((i) => [i.code || '', i.name, i.unit || '', n(i.baseline), n(i.target), n(i.period_value), n(i.to_date), n(i.achieved_pct), i.comment || '']),
      ],
    },
    {
      name: 'Financial',
      rows: [
        ['Budget line', `Budget (${gc})`, `This period (${sc})`, `This period (${gc})`, `Before this period (${gc})`, `To date (${gc})`, 'Spent %', 'Note'],
        ...(model.spend || []).map((l) => [l.line_name, n(l.budget), n(l.period_spend), n(l.period_spend_grant), n(l.previous), n(l.to_date), n(l.pct_spent), l.variance_note || '']),
        ['Total', n(model.spend_totals?.budget), n(model.spend_totals?.period_spend), n(model.spend_totals?.period_spend_grant), '', n(model.spend_totals?.to_date), '', ''],
      ],
    },
    {
      name: 'People reached',
      rows: [
        ['Group', 'People'],
        ['Women', n(b.women)], ['Men', n(b.men)], ['Girls', n(b.girls)], ['Boys', n(b.boys)],
        ['Total', n(b.total)], ['Of whom with a disability', n(b.disability)],
      ],
    },
  ]
}

/** Downloads the donor workbook as .xlsx (xlsx-js-style, loaded only when asked). */
export async function downloadDonorWorkbook(model, fileName, options = {}) {
  const XLSX = await import('xlsx-js-style')
  const wb = XLSX.utils.book_new()
  for (const sheet of donorWorkbookSheets(model, options)) {
    const ws = XLSX.utils.aoa_to_sheet(sheet.rows)
    const width = Math.max(...sheet.rows.map((r) => r.length))
    ws['!cols'] = Array.from({ length: width }, (_, c) => ({ wch: Math.min(50, Math.max(10, ...sheet.rows.map((r) => String(r[c] ?? '').length + 2))) }))
    for (let c = 0; c < (sheet.rows[0] || []).length; c += 1) {
      const cell = ws[XLSX.utils.encode_cell({ r: 0, c })]
      if (cell) cell.s = { font: { bold: true }, fill: { fgColor: { rgb: 'E5E7EB' } } }
    }
    XLSX.utils.book_append_sheet(wb, ws, sheet.name)
  }
  XLSX.writeFile(wb, `${String(fileName || 'Donor report').replace(/[\\/:*?"<>|]+/g, '-')}.xlsx`)
}
