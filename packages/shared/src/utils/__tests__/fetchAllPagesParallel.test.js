import { describe, it, expect, vi } from 'vitest'
import { fetchAllPagesParallel } from '../fetchAllPagesParallel'

/** A fake table of `total` rows served at most `cap` at a time, recording each requested range. */
function fakeTable(total, cap = Infinity) {
  const rows = Array.from({ length: total }, (_, i) => ({ id: i }))
  const ranges = []
  const build = vi.fn(() => ({
    range: async (from, to) => {
      ranges.push([from, to])
      const last = Math.min(to, from + cap - 1)
      return { data: rows.slice(from, last + 1), error: null }
    },
  }))
  return { build, ranges, rows }
}

describe('fetchAllPagesParallel (v1360 F69)', () => {
  it('reads every row with the first pages requested together', async () => {
    const t = fakeTable(1234)
    const res = await fetchAllPagesParallel(t.build, 500)
    expect(res.data.map((r) => r.id)).toEqual(t.rows.map((r) => r.id))
    expect(t.ranges).toEqual([[0, 499], [500, 999], [1000, 1499], [1500, 1999]])
  })

  it('carries on page by page when the last early page is still full', async () => {
    const t = fakeTable(2600)
    const res = await fetchAllPagesParallel(t.build, 500)
    expect(res.data).toHaveLength(2600)
    expect(new Set(res.data.map((r) => r.id)).size).toBe(2600)
    expect(t.ranges.slice(4)).toEqual([[2000, 2499], [2500, 2999]])
  })

  it('a server cap below the page size falls back to reading until an empty page, missing nothing', async () => {
    const t = fakeTable(1650, 300)
    const res = await fetchAllPagesParallel(t.build, 500)
    expect(res.data).toHaveLength(1650)
    expect(new Set(res.data.map((r) => r.id)).size).toBe(1650)
  })

  it('a short list is one useful page (the extra early pages come back empty)', async () => {
    const t = fakeTable(42)
    const res = await fetchAllPagesParallel(t.build, 500)
    expect(res.data).toHaveLength(42)
    expect(t.ranges).toHaveLength(4)
  })

  it('returns the error of any page', async () => {
    const build = () => ({
      range: async (from) => (from === 0
        ? { data: Array.from({ length: 500 }, (_, i) => ({ id: i })), error: null }
        : { data: null, error: { message: 'boom' } }),
    })
    expect(await fetchAllPagesParallel(build, 500)).toEqual({ data: null, error: { message: 'boom' } })
  })
})
