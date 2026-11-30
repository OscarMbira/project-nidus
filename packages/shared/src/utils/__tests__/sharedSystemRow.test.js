import { describe, it, expect } from 'vitest'
import { isSharedSystemRow } from '../sharedSystemRow.js'

describe('isSharedSystemRow', () => {
  it('is true only for a row whose organisation column is loaded and empty', () => {
    expect(isSharedSystemRow({ id: 1, account_id: null })).toBe(true)
    expect(isSharedSystemRow({ id: 1, account_id: 'org-1' })).toBe(false)
  })

  it('does not block rows loaded without the column, or nothing at all', () => {
    expect(isSharedSystemRow({ id: 1 })).toBe(false)
    expect(isSharedSystemRow(null)).toBe(false)
    expect(isSharedSystemRow(undefined)).toBe(false)
  })
})
