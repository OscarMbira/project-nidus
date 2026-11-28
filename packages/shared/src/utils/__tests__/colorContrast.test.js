// v1360: readable colours for data-driven backgrounds (sidebar active item).
import { describe, it, expect } from 'vitest'
import { contrastRatio, readableBackground } from '../colorContrast.js'

describe('contrastRatio', () => {
  it('matches the WCAG values for known pairs', () => {
    expect(contrastRatio('#ffffff', '#000000')).toBeCloseTo(21, 0)
    expect(contrastRatio('#ffffff', '#3b82f6')).toBeCloseTo(3.68, 1)
    expect(contrastRatio('#fff', '#2563eb')).toBeGreaterThan(5)
    expect(contrastRatio('blue', '#fff')).toBeNull()
  })
})

describe('readableBackground', () => {
  it('darkens a background that is too light for white text, just enough', () => {
    const out = readableBackground('#3B82F6')
    expect(out).not.toBe('#3B82F6')
    expect(contrastRatio(out, '#ffffff')).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(out, '#ffffff')).toBeLessThan(5.5)
  })
  it('keeps colours that already pass, and non-hex values, unchanged', () => {
    expect(readableBackground('#2563EB')).toBe('#2563EB')
    expect(readableBackground('#10b981', '#ffffff')).not.toBe('#10b981')
    expect(readableBackground('var(--brand)')).toBe('var(--brand)')
    expect(readableBackground(undefined)).toBeUndefined()
  })
})
