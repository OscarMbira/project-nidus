import { describe, expect, it, vi } from 'vitest'
import {
  levelLabel,
  levelRank,
  resultLabel,
  formatSignalValue,
  countByLevel,
  filterByLevel,
  validateThreshold,
  buildThresholdRows,
  groupTrends,
  buildExplainFindings,
  warningPath,
  getProjectSummary,
  checkNow,
  acknowledgeWarning,
  getLevels,
} from '../earlyWarningService.js'

describe('levels and labels', () => {
  it('ranks and labels levels', () => {
    expect(levelRank('at_risk')).toBe(2)
    expect(levelRank('watch')).toBe(1)
    expect(levelRank('on_track')).toBe(0)
    expect(levelRank('not_checked')).toBe(-1)
    expect(levelLabel('at_risk')).toBe('At risk')
    expect(levelLabel('watch')).toBe('Watch')
    expect(levelLabel('on_track')).toBe('On track')
    expect(levelLabel('not_checked')).toBe('Not checked yet')
  })

  it('labels signal results', () => {
    expect(resultLabel('not_measured')).toBe('Not measured')
    expect(resultLabel('off')).toBe('Switched off')
    expect(resultLabel('watch')).toBe('Watch')
  })
})

describe('formatSignalValue', () => {
  it('formats each unit', () => {
    expect(formatSignalValue(5, 'days')).toBe('5 days')
    expect(formatSignalValue(1, 'days')).toBe('1 day')
    expect(formatSignalValue(12.5, 'percent')).toBe('12.5%')
    expect(formatSignalValue(0.9, 'ratio')).toBe('0.90')
    expect(formatSignalValue(3, 'count')).toBe('3')
    expect(formatSignalValue(1, 'flag')).toBe('Yes')
    expect(formatSignalValue(0, 'flag')).toBe('No')
    expect(formatSignalValue(null, 'days')).toBe('—')
  })
})

describe('overview counts and filters (rule 64)', () => {
  const rows = [
    { project_id: 'a', level: 'at_risk' },
    { project_id: 'b', level: 'watch' },
    { project_id: 'c', level: 'watch' },
    { project_id: 'd', level: 'on_track' },
    { project_id: 'e', level: 'not_checked' },
  ]
  it('counts by level', () => {
    expect(countByLevel(rows)).toEqual({ at_risk: 1, watch: 2, on_track: 1, not_checked: 1, total: 5 })
  })
  it('filters by level; all / unknown keeps every row', () => {
    expect(filterByLevel(rows, 'watch').map((r) => r.project_id)).toEqual(['b', 'c'])
    expect(filterByLevel(rows, 'all')).toHaveLength(5)
    expect(filterByLevel(rows, '')).toHaveLength(5)
  })
})

describe('validateThreshold (mirrors the server)', () => {
  const float = { label: 'Float running out', comparison: 'lte', unit: 'days' }
  const count = { label: 'Overdue milestones', comparison: 'gte', unit: 'count' }
  it('accepts blank values (inherit)', () => {
    expect(validateThreshold(count, '', '')).toBe('')
  })
  it('needs numbers', () => {
    expect(validateThreshold(count, 'abc', '')).toMatch(/number/)
  })
  it('At risk on the worse side', () => {
    expect(validateThreshold(count, '3', '1')).toMatch(/at least/)
    expect(validateThreshold(float, '3', '10')).toMatch(/at most/)
    expect(validateThreshold(float, '10', '3')).toBe('')
  })
  it('no negatives for counts, percentages and ratios; float may be negative', () => {
    expect(validateThreshold(count, '-1', '')).toMatch(/negative/)
    expect(validateThreshold(float, '0', '-2')).toBe('')
  })
})

describe('buildThresholdRows', () => {
  it('sends only changed signals; inherit removes the override', () => {
    const signals = [
      { signal_code: 'a', project: { enabled: true, watch: 5, at_risk: 9 } },
      { signal_code: 'b', project: null },
      { signal_code: 'c', project: null },
    ]
    const edits = {
      a: { inherit: true },
      b: { is_enabled: false, watch_value: '', at_risk_value: '' },
    }
    expect(buildThresholdRows(signals, edits, 'project')).toEqual([
      { signal_code: 'a', inherit: true },
      { signal_code: 'b', inherit: false, is_enabled: false, watch_value: null, at_risk_value: null },
    ])
  })
})

describe('groupTrends', () => {
  it('groups by signal in date order', () => {
    const g = groupTrends([
      { signal_code: 'x', measured_on: '2026-12-02', value: 2, result: 'watch' },
      { signal_code: 'x', measured_on: '2026-12-01', value: 1, result: 'on_track' },
      { signal_code: 'y', measured_on: '2026-12-01', value: 5, result: 'on_track' },
    ])
    expect(g.x.map((p) => p.value)).toEqual([1, 2])
    expect(g.y).toHaveLength(1)
  })
})

describe('buildExplainFindings', () => {
  it('lists the level and open warnings only', () => {
    const text = buildExplainFindings({
      project: { name: 'Example Depot Upgrade' },
      level: 'at_risk',
      warnings: [
        { signal_label: 'Overdue milestones', level: 'at_risk', reason: '2 milestone(s) past their date.', closed_on: null },
        { signal_label: 'Float', level: 'watch', reason: 'old', closed_on: '2026-12-01' },
      ],
    })
    expect(text).toContain('Example Depot Upgrade')
    expect(text).toContain('At risk')
    expect(text).toContain('Overdue milestones')
    expect(text).not.toContain('old')
  })
})

describe('warningPath (rule 16.1: display ID in the URL)', () => {
  it('uses the display ID and keeps the project', () => {
    expect(warningPath('/pm/planning', { id: 'u1', display_id: 'EW-0003' }, 'PRJ-1')).toBe('/pm/planning/early-warning/EW-0003?projectId=PRJ-1')
    expect(warningPath('/app/planning', { id: 'u1', display_id: '' }, null)).toBe('/app/planning/early-warning/u1')
  })
})

describe('server calls', () => {
  const db = (data, error = null) => ({ rpc: vi.fn().mockResolvedValue({ data, error }) })
  it('summary and check now pass the project reference', async () => {
    const d = db({ level: 'watch' })
    await expect(getProjectSummary(d, 'PRJ-1')).resolves.toEqual({ level: 'watch' })
    expect(d.rpc).toHaveBeenCalledWith('early_warning_project_summary', { p_project: 'PRJ-1' })
    await checkNow(d, 'PRJ-1')
    expect(d.rpc).toHaveBeenLastCalledWith('early_warning_check_now', { p_project: 'PRJ-1' })
  })
  it('acknowledge needs a note before calling the server', async () => {
    const d = db({})
    await expect(acknowledgeWarning(d, 'w1', '  ')).rejects.toThrow(/note/)
    expect(d.rpc).not.toHaveBeenCalled()
  })
  it('server errors become plain errors', async () => {
    const d = db(null, { message: 'Project not found.' })
    await expect(getProjectSummary(d, 'x')).rejects.toThrow('Project not found.')
  })
  it('levels: no ids, no call', async () => {
    const d = db([])
    await expect(getLevels(d, [])).resolves.toEqual([])
    expect(d.rpc).not.toHaveBeenCalled()
  })
})
