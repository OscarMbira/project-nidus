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
import { config, signIn, loadPasswords } from '../setup/provision-lib.mjs'
import { PERSONAS } from '../setup/personas.js'

export const DEFAULT_TABLES = [
  'risks', 'issues', 'issue_registers', 'issue_actions', 'benefits_review_plans', 'project_mandates',
  'mandate_deliverables', 'mandate_approvals', 'change_requests', 'stakeholders', 'project_memberships',
  'project_product_descriptions', 'unified_approvals_v', 'unified_governance_actions_v',
  'sim.practice_projects', 'sim.practice_programmes', 'sim.practice_portfolios', 'sim.unified_approvals_v',
  'sim.pmo_legacy_document_templates', 'sim.record_authorisers',
]
const OUTSIDER = 'learner'
const INSIDERS = ['owner', 'pmo', 'pm', 'member']

/** Rows visible to one session in schema.table (count only; -1 with the error when the read is refused). */
export async function countRows(cfg, token, qualified) {
  const [schema, table] = qualified.includes('.') ? qualified.split('.') : ['public', qualified]
  const res = await fetch(`${cfg.url}/rest/v1/${table}?select=*`, {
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
    sessions[key] = (await signIn(cfg, persona.email, pw[persona.email])).token
  }
  const rows = []
  for (const table of list) {
    const row = { table }
    for (const key of [OUTSIDER, ...INSIDERS]) {
      const { count, error } = await countRows(cfg, sessions[key], table)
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

main().catch((e) => { console.error(e.message); process.exit(2) })
