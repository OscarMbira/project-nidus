#!/usr/bin/env node
/**
 * Tenant-isolation probe (v1362 stage 0). Signs in as each test persona and counts the rows it can read in each
 * table. The outsider (the Simulator learner: PMO admin of their own workspace, no Platform membership) must read
 * 0 rows of every organisation table; the insiders (owner, PMO, PM, member of the Platform test organisation) are
 * printed for comparison, so a stage that hides an organisation's own rows shows up as a drop.
 *
 *   node e2e/tools/tenant-probe.mjs                     the default table list below
 *   node e2e/tools/tenant-probe.mjs risks issues sim.practice_projects
 *   --json                                              machine-readable output
 *
 * Exit code 1 when the outsider can read any row of a listed table. Needs e2e/.env.local (E2E_SUPABASE_URL,
 * E2E_SUPABASE_ANON_KEY) and the provisioned persona passwords (e2e/.auth/personas.json).
 */
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { config, signIn, loadPasswords } from '../setup/provision-lib.mjs'
import { PERSONAS } from '../setup/personas.js'

export const DEFAULT_TABLES = [
  'risks', 'issues', 'issue_registers', 'issue_actions', 'benefits_review_plans', 'project_mandates',
  'mandate_deliverables', 'mandate_approvals', 'change_requests', 'stakeholders', 'project_memberships',
  'project_product_descriptions', 'unified_approvals_v', 'unified_governance_actions_v',
  'sim.practice_projects', 'sim.practice_programmes', 'sim.practice_portfolios', 'sim.unified_approvals_v',
  'sim.pmo_legacy_document_templates', 'sim.record_authorisers',
  // v1362 stage 2b (open read rules)
  'user_roles', 'portfolio_projects', 'programme_projects', 'stage_gate_reviews', 'risks_history',
  'issues_history', 'tasks_history', 'stakeholder_relationships', 'strategic_reports', 'workstream_plans',
  'org_menu_bundles', 'budget_categories', 'funding_sources', 'skill_catalog',
  // v1365 early warning: no client grants (read through early_warning_* functions only), so every persona
  // should get 0 rows / a permission error here.
  'early_warning_thresholds', 'early_warning_measurements', 'early_warning_warnings', 'early_warning_project_status',
  'sim.early_warning_thresholds', 'sim.early_warning_measurements', 'sim.early_warning_warnings', 'sim.early_warning_project_status',
  // v1367 lessons to risks: no client grants (lessons_to_risks_* functions only).
  'lesson_suggestion_decisions', 'lessons_to_risks_prompts', 'lessons_to_risks_settings',
  'sim.lesson_suggestion_decisions', 'sim.lessons_to_risks_prompts', 'sim.lesson_library',
  // v1368 benefits after closure: aftercare and events read through benefits_after_closure_* functions; practice
  // benefits and their measurements are scoped to the learner's practice projects.
  'benefit_aftercare', 'benefit_aftercare_events', 'benefits_after_closure_settings',
  'sim.practice_benefits', 'sim.practice_benefit_measurements', 'sim.benefit_aftercare', 'sim.benefit_aftercare_events',
  // v1369 offline field capture: everything goes through field_capture_* functions; progress notes are read by
  // project members only. The settings tables have no client access at all.
  'field_capture_settings', 'field_capture_register_settings', 'field_capture_meta', 'field_capture_changes', 'field_capture_offline_projects',
  'field_capture_device_status', 'task_progress_notes',
  'sim.field_capture_meta', 'sim.field_capture_changes', 'sim.field_capture_offline_projects', 'sim.task_progress_notes',
  // v1370 approvals on the move: settings, provider, contacts, codes, messages and ledger go through
  // mobile_approvals_* functions only (no client access); status updates are read by project members only.
  'mobile_approvals_settings', 'mobile_approvals_provider', 'mobile_approvals_contacts', 'mobile_approvals_codes',
  'mobile_approvals_messages', 'mobile_approvals_ledger', 'project_status_updates',
  'sim.practice_project_status_updates', 'sim.mobile_approvals_contacts', 'sim.mobile_approvals_preview',
  // v1371 client and donor portal: everything goes through portal_* functions (no client access); portal set-up
  // and sections are read by project members only. portal_text_catalogue is shared wording (not listed).
  'client_portal_configs', 'client_portal_sections', 'client_portal_guests', 'client_portal_sessions', 'portal_settings',
  'portal_guest_codes', 'portal_evidence_items', 'portal_evidence_files', 'portal_signoffs', 'portal_shared_items',
  'portal_reports', 'portal_activity',
  'sim.client_portal_guests', 'sim.client_portal_sessions', 'sim.portal_evidence_items', 'sim.portal_evidence_files',
  'sim.portal_signoffs', 'sim.portal_shared_items', 'sim.portal_reports',
  // v1372 donor reporting: no client grants at all (donor_* functions only); system template rows are not readable either.
  'donor_reporting_settings', 'donor_report_templates', 'donor_report_template_sections', 'donor_grant_setups', 'donor_grant_indicators', 'donor_report_periods', 'donor_reports', 'donor_report_indicator_values', 'donor_report_spend_lines', 'donor_report_annexes', 'donor_report_approvals',
  'sim.donor_report_templates', 'sim.donor_report_template_sections', 'sim.donor_grant_setups', 'sim.donor_grant_indicators', 'sim.donor_report_periods', 'sim.donor_reports', 'sim.donor_report_indicator_values', 'sim.donor_report_spend_lines', 'sim.donor_report_annexes', 'sim.donor_report_approvals',
  // v1373 Simulator training teams: no client grants (sim.tb_* functions only); team tables read only through them too.
  'sim.training_settings', 'sim.training_instructors', 'sim.training_cohorts', 'sim.training_cohort_members', 'sim.training_cohort_instructors', 'sim.training_assignments', 'sim.training_assignment_reminders', 'sim.training_team_notices', 'sim.certificate_requests', 'sim.team_payments', 'sim.training_certificate_pending',
  // v1374 accounting export: no client grants (ae_* functions only); ledger tokens and sign-in states are service-role only.
  'accounting_settings', 'ledger_connections', 'ledger_connection_tokens', 'ledger_connect_states', 'ledger_lists', 'ledger_mappings', 'project_ledger_settings', 'client_ledger_links', 'accounting_records', 'accounting_export_batches', 'accounting_export_batch_items',
  'sim.ledger_connections', 'sim.ledger_lists', 'sim.ledger_mappings', 'sim.project_ledger_settings', 'sim.client_ledger_links', 'sim.accounting_records', 'sim.accounting_export_batches', 'sim.accounting_export_batch_items', 'sim.ae_practice_contacts', 'sim.ae_practice_documents', 'sim.ae_practice_payments', 'sim.ae_practice_spend',
  // v1375 tracker sync: no client grants (ts_* functions only); tokens and sign-in states are service-role only.
  'tracker_settings', 'tracker_connections', 'tracker_connection_tokens', 'tracker_connect_states', 'tracker_targets', 'tracker_project_links', 'tracker_status_map', 'tracker_item_links', 'tracker_sync_log',
  'sim.tracker_connections', 'sim.tracker_targets', 'sim.tracker_project_links', 'sim.tracker_status_map', 'sim.tracker_item_links', 'sim.tracker_sync_log', 'sim.tracker_practice_items',
]
// Not listed: tables where the outsider legitimately sees shared system rows (e.g. form_templates — system
// templates have no organisation), so a non-zero count there is expected, not a leak.
// user_roles: the person's own roles are left out of the count (OWN_ROWS below).
const OUTSIDER = 'learner'
const INSIDERS = ['owner', 'pmo', 'pm', 'member']

// Rows a person may always see about themselves are not a leak: leave them out of the count.
// sim.practice_projects: a learner's own practice projects (e.g. the ones the gate scenarios create) — v1375.
const OWN_ROWS = {
  user_roles: (me) => `&user_id=neq.${me}`,
  'sim.practice_projects': (me, authId) => `&user_id=not.in.(${[me, authId].filter(Boolean).join(',')})`,
}

/**
 * Rows visible to one session in schema.table (count only; -1 with the error when the read is refused).
 * `me` = the session's public.users id (`authId` its sign-in id), used to leave out the person's own rows (OWN_ROWS).
 */
export async function countRows(cfg, token, qualified, me = null, authId = null) {
  const [schema, table] = qualified.includes('.') ? qualified.split('.') : ['public', qualified]
  const ownRule = OWN_ROWS[schema === 'public' ? table : qualified]
  const own = me && ownRule ? ownRule(me, authId) : ''
  const res = await fetch(`${cfg.url}/rest/v1/${table}?select=*${own}`, {
    headers: { apikey: cfg.anonKey, Authorization: `Bearer ${token}`, 'Accept-Profile': schema, Prefer: 'count=exact', Range: '0-0' },
  })
  if (!res.ok && res.status !== 206 && res.status !== 416) {
    const body = await res.text().catch(() => '')
    return { count: -1, error: `${res.status} ${body.slice(0, 120)}` }
  }
  const total = (res.headers.get('content-range') || '').split('/')[1]
  return { count: total === undefined || total === '*' ? 0 : Number(total) }
}

async function main() {
  const args = process.argv.slice(2)
  const json = args.includes('--json')
  const tables = args.filter((a) => !a.startsWith('--'))
  const list = tables.length ? tables : DEFAULT_TABLES
  const cfg = config()
  const pw = loadPasswords()
  const sessions = {}
  for (const key of [OUTSIDER, ...INSIDERS]) {
    const persona = PERSONAS[key]
    const s = await signIn(cfg, persona.email, pw[persona.email])
    const users = await fetch(`${cfg.url}/rest/v1/users?auth_user_id=eq.${s.authUserId}&select=id`, {
      headers: { apikey: cfg.anonKey, Authorization: `Bearer ${s.token}` },
    }).then((r) => r.json()).catch(() => [])
    sessions[key] = { token: s.token, authId: s.authUserId, me: Array.isArray(users) && users[0] ? users[0].id : null }
  }
  const rows = []
  for (const table of list) {
    const row = { table }
    for (const key of [OUTSIDER, ...INSIDERS]) {
      const { count, error } = await countRows(cfg, sessions[key].token, table, sessions[key].me, sessions[key].authId)
      row[key] = count
      if (error) row[`${key}_error`] = error
    }
    rows.push(row)
  }
  const leaks = rows.filter((r) => r[OUTSIDER] > 0)
  if (json) {
    console.log(JSON.stringify({ rows, leaks: leaks.map((r) => r.table) }, null, 2))
  } else {
    console.log(`${'table'.padEnd(38)} ${OUTSIDER.padStart(8)} ${INSIDERS.map((k) => k.padStart(7)).join(' ')}`)
    for (const r of rows) {
      const mark = r[OUTSIDER] > 0 ? '  ← LEAK' : ''
      console.log(`${r.table.padEnd(38)} ${String(r[OUTSIDER]).padStart(8)} ${INSIDERS.map((k) => String(r[k]).padStart(7)).join(' ')}${mark}`)
      for (const k of [OUTSIDER, ...INSIDERS]) if (r[`${k}_error`]) console.log(`   ${k}: ${r[`${k}_error`]}`)
    }
    console.log(leaks.length ? `\n${leaks.length} table(s) readable by the outsider.` : '\nNo table readable by the outsider.')
  }
  process.exit(leaks.length ? 1 : 0)
}

// Run only when called directly (the gate's tenant-isolation spec imports countRows / DEFAULT_TABLES).
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(e.message); process.exit(2) })
}
