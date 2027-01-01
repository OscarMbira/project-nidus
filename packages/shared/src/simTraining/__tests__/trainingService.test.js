/** v1373 — Simulator training teams: service helpers. */
import { describe, expect, it, vi } from 'vitest'
import {
  REASON_TEXT, reasonText, unwrap, getTeam, inviteBulk, cohortPath, assignmentCreatePath, buyPath, verifyUrl, learnerPath,
  competenceSummary, levelLabel, roleLabel, normaliseBulkRows, parsePastedLearners, bulkCsvTemplate, bulkJsonTemplate,
  checkoutPayload, learnerExportRows, buildLearnerExport, scoreText,
} from '../trainingService.js'

const dbWith = (data, error = null) => ({ rpc: vi.fn(async () => ({ data, error })) })

describe('trainingService — calls', () => {
  it('unwraps ok:false into a plain message with the reason', async () => {
    await expect(getTeam(dbWith({ ok: false, reason: 'not_found' }), 't1')).rejects.toMatchObject({ reason: 'not_found', message: REASON_TEXT.not_found })
    expect(unwrap({ ok: true, x: 1 })).toEqual({ ok: true, x: 1 })
    expect(reasonText('below_minimum', { min_seats: 5 })).toBe('A new team needs at least 5 seats.')
    expect(reasonText('nope')).toMatch(/Something went wrong/)
  })

  it('calls sim.tb_team_get with the team id', async () => {
    const db = dbWith({ ok: true, team: { id: 't1' } })
    await getTeam(db, 't1')
    expect(db.rpc).toHaveBeenCalledWith('tb_team_get', { p_team: 't1' })
  })

  it('returns a bulk check with row problems instead of throwing', async () => {
    const check = { ok: false, reason: 'rows_invalid', rows: [{ row: 1, problem: 'email_invalid' }] }
    expect(await inviteBulk(dbWith(check), 't1', [{ email: 'x' }], false)).toEqual(check)
    await expect(inviteBulk(dbWith({ ok: false, reason: 'not_allowed' }), 't1', [], false)).rejects.toMatchObject({ reason: 'not_allowed' })
  })
})

describe('trainingService — links and labels', () => {
  it('puts display IDs in addresses', () => {
    expect(cohortPath('SCOH-0001')).toBe('/simulator/practice-training-team/cohorts/SCOH-0001')
    expect(assignmentCreatePath('SCOH-0001')).toBe('/simulator/practice-training-team/assignments/new?cohort=SCOH-0001')
    expect(learnerPath('s1')).toBe('/simulator/practice-training-team/learners/s1')
    expect(buyPath()).toBe('/simulator/practice-training-team/buy')
    expect(buyPath('renew', 't1')).toBe('/simulator/practice-training-team/buy?action=renew&team=t1')
    expect(verifyUrl('SIM-X-1', 'https://sim.nidus.example/')).toBe('https://sim.nidus.example/verify/SIM-X-1')
  })

  it('labels levels, roles and scores', () => {
    expect(levelLabel('competent')).toBe('Competent')
    expect(levelLabel(undefined)).toBe('Not rated yet')
    expect(roleLabel('pmo_analyst')).toBe('PMO Analyst')
    expect(roleLabel('new_role')).toBe('New Role')
    expect(scoreText(72.4)).toBe('72%')
    expect(scoreText(null)).toBe('—')
  })

  it('summarises competence by method', () => {
    expect(competenceSummary(null)).toMatch(/No finished practice runs/)
    expect(competenceSummary({ method: 'score', competent: false, best_score: 60, score_fallback_pct: 70 })).toMatch(/60%, 70% needed/)
    expect(competenceSummary({ method: 'assessor', competent: true })).toMatch(/Competent overall/)
  })
})

describe('trainingService — bulk invite (rule 71)', () => {
  it('normalises headers, aliases and cohort lists; drops blank rows', () => {
    expect(normaliseBulkRows([{ 'E-mail': ' Learner@Company.Example ', 'Full name': 'Trainee', Cohort: 'Spring intake; Autumn' }, { email: '' }]))
      .toEqual([{ email: 'learner@company.example', name: 'Trainee', cohorts: ['Spring intake', 'Autumn'] }])
  })

  it('reads pasted lines', () => {
    expect(parsePastedLearners('a@b.example\nc@d.example, Trainee Two, Spring intake\n\n')).toEqual([
      { email: 'a@b.example', name: '', cohorts: [] },
      { email: 'c@d.example', name: 'Trainee Two', cohorts: ['Spring intake'] },
    ])
  })

  it('embeds a data dictionary in CSV and JSON templates', () => {
    const csv = bulkCsvTemplate()
    expect(csv).toMatch(/^# DATA DICTIONARY/)
    expect(csv).toMatch(/# email \| Yes \| Email \| 254/)
    expect(csv).toMatch(/\nemail,name,cohorts\n/)
    const json = JSON.parse(bulkJsonTemplate())
    expect(json.DATA_DICTIONARY.map((d) => d.field)).toEqual(['email', 'name', 'cohorts'])
    expect(json.rows[0].email).toMatch(/@company\.example$/)
  })
})

describe('trainingService — checkout and exports', () => {
  it('builds the Paynow payload the webhook expects', () => {
    const p = checkoutPayload({ quote: { action: 'add_seats', seats: 3, billing_cycle: 'monthly', amount: 20, currency: 'USD' }, teamId: 't1', reference: 'SIMT-1', origin: 'https://sim.example', supabaseUrl: 'https://db.example' })
    expect(p.amount).toBe(20)
    expect(p.metadata).toMatchObject({ product: 'sim_team', action: 'add_seats', seats: 3, team_id: 't1' })
    expect(p.resultUrl).toBe('https://db.example/functions/v1/paynow-webhook')
    expect(p.returnUrl).toBe('https://sim.example/simulator/practice-training-team?paid=SIMT-1')
  })

  it('flattens learners for list exports (one cohort per line)', () => {
    expect(learnerExportRows([{ name: 'A', email: 'a@b.example', status: 'claimed', cohorts: [{ name: 'X' }, { name: 'Y' }], best_score: 81 }])[0])
      .toMatchObject({ status: 'Active', cohorts: 'X\nY', best_score: '81%', runs_completed: 0 })
  })

  it('builds a learner record export with real tables (rule 38.1)', () => {
    const out = buildLearnerExport({
      seat: { name: 'A', email: 'a@b.example', status: 'claimed', cohorts: [] },
      window: { from: '2027-01-01' }, competence_role: 'project_manager',
      competence: { method: 'assessor', competent: true, competencies: [{ label: 'Risk', level: 'advanced', level_avg: 4, ratings: 2 }] },
      runs: [{ scenario: 'S', completed_at: '2027-01-02', score: 80 }], assignments: [], certificates: [],
    })
    expect(out.sections[0].fields.every((f) => f.fact)).toBe(true)
    expect(out.sections[1].fields[0].table).toEqual({ headers: ['Competency', 'Level', 'Average (1–4)', 'Ratings'], rows: [['Risk', 'Advanced', 4, '2']] })
    expect(out.record.to).toBe('Now')
    expect(out.record.runs).toBe('S: 80%')
  })
})
