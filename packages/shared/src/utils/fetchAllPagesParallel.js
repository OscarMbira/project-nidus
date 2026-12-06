/**
 * Read every row of a query past the server's row cap, with the first pages fetched side by side
 * (v1360 F45 / F69).
 *
 * The sidebar read its lists one page after another (menu items in 3 pages, role grants in 3);
 * at ~0.3–0.8 s per round trip that chain took several seconds of a 13 s sign-in. Asking for an
 * exact row count first was tried and dropped: the count runs the row-level rules over every row
 * and made the first page ~0.5 s slower. Instead the first `ahead` pages are requested at once
 * (an empty extra page is cheap); if the last of them is still full, reading carries on page by
 * page, so no row is ever missed.
 *
 * `build()` must return a fresh query builder (before `.range()`) ordered by a unique column
 * (e.g. `id`), so pages fetched in parallel neither overlap nor skip rows.
 *
 * @param {() => any} build
 * @param {number} pageSize rows to ask for per page
 * @param {{ ahead?: number }} [options] pages to request at once (default 4)
 * @returns {Promise<{ data: any[] | null, error: any }>}
 */
export async function fetchAllPagesParallel(build, pageSize, { ahead = 4 } = {}) {
  const firstPages = await Promise.all(
    Array.from({ length: ahead }, (_, i) => build().range(i * pageSize, (i + 1) * pageSize - 1)),
  )
  const failed = firstPages.find((page) => page.error)
  if (failed) return { data: null, error: failed.error }

  const firstLength = (firstPages[0].data || []).length
  if (firstLength < pageSize && firstPages.slice(1).some((page) => (page.data || []).length > 0)) {
    // The server caps pages below pageSize, so the parallel ranges left gaps: read page by page.
    return readSequentially(build, pageSize, 0, [], { untilEmpty: true })
  }

  const rows = []
  for (const page of firstPages) {
    const batch = page.data || []
    rows.push(...batch)
    if (batch.length < pageSize) return { data: rows, error: null }
  }
  return readSequentially(build, pageSize, ahead * pageSize, rows)
}

async function readSequentially(build, pageSize, startOffset, rows, { untilEmpty = false } = {}) {
  let offset = startOffset
  for (;;) {
    const page = await build().range(offset, offset + pageSize - 1)
    if (page.error) return { data: null, error: page.error }
    const batch = page.data || []
    rows.push(...batch)
    if (batch.length === 0 || (!untilEmpty && batch.length < pageSize)) return { data: rows, error: null }
    offset += batch.length
  }
}
