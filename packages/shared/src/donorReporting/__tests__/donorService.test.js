import { describe, expect, it, vi } from 'vitest'
import {
  annexFolder, buildDonorReportExport, donorBase, donorWorkbookSheets, num, periodStatus, reasonText, reportPath,
  reportStatus, saveReport, sectionKey, sectionProblems, templatesBase, toNumberText, unwrap,
} from '../donorService.js'

const model = {
  reference: 'DRP-0001',
  version: 1,
  status: 'draft',
  project: { code: 'PRJ-1', name: 'Clean water' },
  grant: { display_id: 'GRT-0001', title: 'Clean water grant', donor: 'Example Foundation' },
  setup: { grant_currency: 'USD', spending_currency: 'EUR' },
  period: { number: 1, start: '2026-01-01', end: '2026-06-30', due: '2026-07-30' },
  rate: 1.1,
  sections: [
    { key: 'summary', kind: 'summary', label: 'Summary' },
    { key: 'results', kind: 'results', label: 'Results' },
    { key: 'financial', kind: 'financial', label: 'Financial report' },
    { key: 'beneficiaries', kind: 'beneficiaries', label: 'People reached' },
    { key: 'risks', kind: 'risks', label: 'Risks' },
  ],
  narratives: { summary: 'Wells finished in London and Cairo pilots.' },
  indicators: [{ code: 'IND-1', name: 'People with clean water', unit: 'people', baseline: 0, target: 1000, period_value: 150, to_date: 350, achieved_pct: 35 }],
  spend: [{ line_name: 'Staff', budget: 600000, period_spend: 110000, period_spend_grant: 100000, previous: 60000, to_date: 160000, pct_spent: 26.67, variance_note: null }],
  spend_totals: { budget: 600000, period_spend: 110000, period_spend_grant: 100000, to_date: 160000 },
  beneficiaries: { women: 40, men: 30, girls: null, boys: 5, total: 75, disability: null },
  risks: [{ code: 'R-1', title: 'Pump delay', level: 'High', note: 'Spare pumps ordered' }],
  annexes: [],
}

describe('donorService', () => {
  it('builds app links', () => {
    expect(donorBase('platform')).toBe('/pm/reporting/donor-reports')
    expect(donorBase('simulator')).toBe('/simulator/practice-donor-reports')
    expect(templatesBase('platform')).toBe('/pmo/admin/donor-report-templates')
    expect(reportPath('simulator', 'SDRP 1')).toBe('/simulator/practice-donor-reports/SDRP%201')
    expect(reportPath('platform', 'DRP-0001')).toBe('/donor-reports/DRP-0001')
    expect(annexFolder('simulator', 'p1', 'r1')).toBe('simulator/p1/r1/')
    expect(annexFolder('platform', 'p1', 'r1')).toBe('platform/p1/r1/')
  })

  it('turns answers into plain errors, with the problems listed', () => {
    expect(unwrap({ ok: true, id: 1 })).toEqual({ ok: true, id: 1 })
    expect(() => unwrap({ ok: false, reason: 'same_person' })).toThrow('The same person cannot give both sign-offs')
    try {
      unwrap({ ok: false, reason: 'incomplete', problems: ['Enter the exchange rate for the period.'] })
    } catch (e) {
      expect(e.message).toContain('Enter the exchange rate')
      expect(e.problems).toHaveLength(1)
    }
    expect(reasonText('nope')).toMatch(/Something went wrong/)
  })

  it('calls the save function with the report and payload', async () => {
    const db = { rpc: vi.fn().mockResolvedValue({ data: { ok: true, id: 'r1' }, error: null }) }
    await saveReport(db, 'r1', { rate: '1.1' })
    expect(db.rpc).toHaveBeenCalledWith('donor_report_save', { p_report: 'r1', p_payload: { rate: '1.1' } })
  })

  it('labels report and period status', () => {
    expect(reportStatus(null).label).toBe('Not started')
    expect(reportStatus({ status: 'draft', returned_at: '2026-01-01' }).key).toBe('returned')
    expect(reportStatus({ status: 'submitted' }).label).toBe('Waiting for sign-off')
    expect(periodStatus({ period_status: 'reported' }).label).toBe('Reported')
    expect(periodStatus({ period_status: 'open', overdue: true }).key).toBe('overdue')
    expect(periodStatus({ period_status: 'open', report: { status: 'draft' } }).label).toBe('Draft')
  })

  it('makes section keys and checks sections', () => {
    expect(sectionKey('Lessons learned')).toBe('lessons_learned')
    expect(sectionKey('2027 plans')).toBe('section_2027_plans')
    expect(sectionKey('Summary', ['summary'])).toBe('summary_2')
    expect(sectionProblems([])).toEqual(['Add at least one section.'])
    expect(sectionProblems([{ kind: 'results', label: 'A' }, { kind: 'results', label: 'B' }])[0]).toMatch(/only once/)
    expect(sectionProblems([{ kind: 'narrative', label: 'A' }, { kind: 'narrative', label: 'B' }])).toEqual([])
  })

  it('formats numbers and number text', () => {
    expect(num(1234567.891)).toBe('1,234,567.89')
    expect(num(null)).toBe('—')
    expect(toNumberText(' 4,050,000 ')).toBe('4050000')
  })

  it('builds record export sections with tables for results and spending (rule 38.1)', () => {
    const { sections, record } = buildDonorReportExport(model)
    expect(sections[0].fields.every((f) => f.fact)).toBe(true)
    const results = sections.find((s) => s.title === 'Results').fields[0]
    expect(results.table.headers).toContain('To date')
    expect(results.table.rows[0]).toContain('350')
    const financial = sections.find((s) => s.title === 'Financial report')
    expect(financial.fields[2].table.headers[1]).toBe('Budget (USD)')
    expect(financial.fields[2].table.rows[0][2]).toBe('110,000')
    expect(record.n_summary).toContain('London')
    expect(record.b_total).toBe('75')
    expect(record.period).toBe('Period 1: 2026-01-01 to 2026-06-30')
  })

  it('builds the workbook sheets with numbers kept as numbers', () => {
    const sheets = donorWorkbookSheets(model)
    expect(sheets.map((s) => s.name)).toEqual(['Summary', 'Results', 'Financial', 'People reached'])
    const fin = sheets.find((s) => s.name === 'Financial').rows
    expect(fin[1][2]).toBe(110000)
    expect(fin[fin.length - 1][0]).toBe('Total')
    expect(sheets.find((s) => s.name === 'People reached').rows[3]).toEqual(['Girls', ''])
  })
})
