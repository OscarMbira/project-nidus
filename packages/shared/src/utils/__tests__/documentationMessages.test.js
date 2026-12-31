import { describe, it, expect } from 'vitest'
import {
  DOCUMENTATION_GUIDE_MISSING,
  HELP_CENTRE_UNAVAILABLE,
  documentationGuideUnavailable,
} from '../documentationMessages.js'

describe('documentationMessages', () => {
  it('names the guide without a file name or folder path', () => {
    const copy = documentationGuideUnavailable('RAID Log Guide')
    expect(copy.title).toBe('RAID Log Guide is not available right now')
    expect(copy.detail).toMatch(/Choose another guide/)
    expect(`${copy.title} ${copy.detail}`).not.toMatch(/\.md|Documentation folder|markdown/i)
  })

  it('keeps Help and missing-guide copy free of technical file details', () => {
    expect(HELP_CENTRE_UNAVAILABLE).not.toMatch(/supabase|sql|rls/i)
    expect(DOCUMENTATION_GUIDE_MISSING).toMatch(/Choose another guide/)
  })
})
