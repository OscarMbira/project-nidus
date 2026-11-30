#!/usr/bin/env node
/**
 * v1362 guard (CLAUDE.md rule 81): every row-level security rule limits rows to the reader's own organisation.
 * Checks SQL files numbered from FIRST_CHECKED_VERSION on (earlier files are remediated in the database by the
 * v1362 stages; their history is not re-checked).
 *
 * Fails when a new SQL file:
 *   1. puts an unscoped admin / role check in a rule — is_pmo_admin_user(), is_user_pmo_admin(…),
 *      user_has_pmo_role(…), user_has_pm_role(…), or an inline "holds pmo_admin / System Admin anywhere" lookup on
 *      user_roles — instead of the scoped helpers (auth_user_accessible_project_ids(), auth_user_account_ids(),
 *      auth_user_pmo_admin_project_ids(), auth_user_pmo_admin_account_ids(), …);
 *   2. creates a rule that never asks who the reader is — USING (true), USING (is_deleted = false), or only
 *      auth.role() = 'authenticated'. A genuine shared lookup (e.g. countries) is allowed when the line before
 *      the CREATE POLICY says:  -- tenant-rls: allow <reason>
 *   3. creates a public / sim table without ENABLE ROW LEVEL SECURITY for it in the same file;
 *   4. creates a public / sim view without security_invoker (a view otherwise skips its tables' rules).
 *
 *   node scripts/check-tenant-rls.mjs            check SQL/
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const FIRST_CHECKED_VERSION = 1654

export function sqlVersion(fileName) {
  const m = /^v(\d+)[a-z]?_/i.exec(path.basename(fileName))
  return m ? Number(m[1]) : null
}

/** Remove block comments and -- comments, keeping the "tenant-rls: allow" markers as a token. */
function prepare(sql) {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--\s*tenant-rls:\s*allow[^\n]*/gi, ' __TENANT_RLS_ALLOW__ ')
    .replace(/--[^\n]*/g, ' ')
}

/** Top-level statements (split on ';' outside $$ … $$ bodies and quotes). */
export function statements(sql) {
  const out = []
  let cur = ''
  let inDollar = false
  let inQuote = false
  for (let i = 0; i < sql.length; i += 1) {
    const ch = sql[i]
    if (!inQuote && sql.startsWith('$$', i)) { inDollar = !inDollar; cur += '$$'; i += 1; continue }
    if (!inDollar && ch === "'") inQuote = !inQuote
    if (!inDollar && !inQuote && ch === ';') { out.push(cur.trim()); cur = ''; continue }
    cur += ch
  }
  if (cur.trim()) out.push(cur.trim())
  return out
}

const UNSCOPED_CALL = /\b(is_pmo_admin_user\s*\(|is_user_pmo_admin\s*\(|user_has_pmo_role\s*\(|user_has_pm_role\s*\()/i
const INLINE_ROLE = /user_roles[\s\S]*role_name[\s\S]*(pmo_admin|pmo admin|system admin|system_admin|org_admin|super_admin)/i
const SCOPED = /(auth_user_accessible_project_ids|auth_user_account_ids|auth_user_pmo_admin_project_ids|auth_user_pmo_admin_account_ids|auth_user_colleague_ids|auth_user_visible_practice_project_ids|auth_pmo_admin_practice_project_ids|_of_project\s*\(|_of_account\s*\(|belongs_to_account\s*\()/i
const OPEN_EXPR = String.raw`(true|\(?\s*is_deleted\s*=\s*false\s*\)?|\(?\s*auth\.role\(\)\s*=\s*'authenticated'(::text)?\s*\)?|\(?\s*auth\.uid\(\)\s+IS\s+NOT\s+NULL\s*\)?)`
const OPEN_USING = new RegExp(String.raw`\bUSING\s*\(\s*${OPEN_EXPR}\s*\)\s*(WITH\s+CHECK|$)`, 'i')
// v1661: an insert / update check that only asks "is signed in" lets anyone write into any organisation
const OPEN_CHECK = new RegExp(String.raw`\bWITH\s+CHECK\s*\(\s*${OPEN_EXPR}\s*\)\s*$`, 'i')

/** Problems in one SQL file's text. */
export function checkSql(sql, file = 'sql') {
  const problems = []
  const stmts = statements(prepare(sql))
  for (const raw of stmts) {
    const allowed = raw.includes('__TENANT_RLS_ALLOW__')
    const s = raw.replace(/__TENANT_RLS_ALLOW__/g, ' ').trim()
    const isPolicy = /^(CREATE|ALTER)\s+POLICY\b/i.test(s)
    if (isPolicy) {
      const name = (/POLICY\s+("?[^"\s]+"?)/i.exec(s) || [])[1] || '?'
      if (UNSCOPED_CALL.test(s)) problems.push(`${file}: rule ${name} uses an unscoped admin / role check — use the organisation-scoped helpers`)
      else if (INLINE_ROLE.test(s) && !SCOPED.test(s)) problems.push(`${file}: rule ${name} tests an admin role held anywhere (inline user_roles lookup) — scope it to the row's project / organisation`)
      if (/^CREATE\s+POLICY\b/i.test(s) && (OPEN_USING.test(s) || OPEN_CHECK.test(s)) && !allowed) problems.push(`${file}: rule ${name} never asks who the reader is — scope it, or mark a shared lookup with "-- tenant-rls: allow <reason>"`)
    }
  }
  // Tables created without row-level security switched on in the same file.
  const text = prepare(sql)
  for (const m of text.matchAll(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(public|sim)\.("?)([a-z0-9_]+)\2/gi)) {
    const [schema, table] = [m[1].toLowerCase(), m[3].toLowerCase()]
    const enable = new RegExp(`ALTER\\s+TABLE\\s+(?:IF\\s+EXISTS\\s+)?(?:ONLY\\s+)?${schema}\\.${table}\\s+ENABLE\\s+ROW\\s+LEVEL\\s+SECURITY`, 'i')
    if (!enable.test(text)) problems.push(`${file}: table ${schema}.${table} is created without ENABLE ROW LEVEL SECURITY`)
  }
  // Views without security_invoker.
  for (const m of text.matchAll(/CREATE\s+(?:OR\s+REPLACE\s+)?VIEW\s+(public|sim)\.([a-z0-9_]+)([\s\S]{0,200}?)\bAS\b/gi)) {
    if (!/security_invoker\s*=\s*(true|on)/i.test(m[3])) problems.push(`${file}: view ${m[1]}.${m[2]} has no WITH (security_invoker = true) — it would skip its tables' rules`)
  }
  return problems
}

export function checkFiles(files) {
  const problems = []
  for (const f of files) {
    if (/_tests?\.sql$/i.test(f)) continue
    const v = sqlVersion(f)
    if (v === null || v < FIRST_CHECKED_VERSION) continue
    problems.push(...checkSql(fs.readFileSync(f, 'utf8'), path.basename(f)))
  }
  return problems
}

function main() {
  const dir = path.join(ROOT, 'SQL')
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).map((f) => path.join(dir, f))
  const problems = checkFiles(files)
  if (problems.length) {
    console.error(`Tenant isolation check: ${problems.length} problem(s)\n  ${problems.join('\n  ')}`)
    process.exit(1)
  }
  console.log(`Tenant isolation check: OK (${files.filter((f) => (sqlVersion(f) ?? 0) >= FIRST_CHECKED_VERSION).length} SQL file(s) from v${FIRST_CHECKED_VERSION} checked)`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
