import { describe, it, expect } from 'vitest'
import { helpArticlePath, helpContactPath, helpFaqPath, helpCentreBase } from '../helpCentrePaths.js'

describe('helpCentrePaths (v1366)', () => {
  it('uses live signed-in routes for each app', () => {
    expect(helpCentreBase('platform')).toBe('/platform/help')
    expect(helpCentreBase('simulator')).toBe('/simulator/help')
    expect(helpCentreBase('planner')).toBe('/app/help')
    expect(helpArticlePath('planner', 'getting-started-planner')).toBe('/app/help/articles/getting-started-planner')
    expect(helpFaqPath('simulator')).toBe('/simulator/help/faq')
    expect(helpContactPath('platform', 'cannot sign in')).toBe('/platform/help/contact?q=cannot%20sign%20in')
  })
})
