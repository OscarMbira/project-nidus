/**
 * v1362 stage 5 — tenant isolation in the gate (CLAUDE.md rule 81).
 * Signs in as a user of ANOTHER organisation (the e2e learner: PMO admin of their own workspace, no Platform
 * membership) and checks that every listed organisation table returns 0 rows of the test organisation's data —
 * the same counts as `node e2e/tools/tenant-probe.mjs`. Runs after setup-provision (the learner's workspace exists).
 */
import { test, expect } from '@playwright/test'
import { config, signIn, loadPasswords } from '../setup/provision-lib.mjs'
import { PERSONAS } from '../setup/personas.js'
import { DEFAULT_TABLES, countRows } from '../tools/tenant-probe.mjs'

test.describe('Tenant isolation (v1362)', () => {
  test('a user of another organisation reads none of its rows', async () => {
    test.setTimeout(10 * 60_000)
    const cfg = config()
    const pw = loadPasswords()
    const learner = PERSONAS.learner
    const session = await signIn(cfg, learner.email, pw[learner.email])
    const users = await fetch(`${cfg.url}/rest/v1/users?auth_user_id=eq.${session.authUserId}&select=id`, {
      headers: { apikey: cfg.anonKey, Authorization: `Bearer ${session.token}` },
    }).then((r) => r.json())
    const me = Array.isArray(users) && users[0] ? users[0].id : null

    const leaks = []
    for (const table of DEFAULT_TABLES) {
      const { count, error } = await countRows(cfg, session.token, table, me, session.authUserId)
      // A refused read (permission denied, no grant) is not a leak; a positive count is.
      if (count > 0) leaks.push(`${table}: ${count} row(s)`)
      if (error && !/42501|permission denied|PGRST/.test(error)) leaks.push(`${table}: unexpected error ${error}`)
    }
    expect(leaks, `tables readable by another organisation:\n${leaks.join('\n')}`).toEqual([])
  })
})
