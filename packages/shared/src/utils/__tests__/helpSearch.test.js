import { describe, it, expect } from 'vitest'
import { expandHelpQuery, searchHelpCatalogue, articleMatchesApp } from '../helpSearch.js'

const articles = [
  {
    slug: 'cannot-sign-in',
    title: 'I cannot sign in',
    excerpt: 'What to check when sign-in fails.',
    content: 'Open the sign-in page and use the email address for your invitation.',
    tags: ['app:all', 'kind:troubleshoot'],
    sort_order: 10,
  },
  {
    slug: 'invite-a-member',
    title: 'Invite a member',
    excerpt: 'Send an invitation to join the organisation.',
    content: 'Open Members and choose Invite. The person receives an email.',
    tags: ['app:platform', 'app:planner', 'kind:howto'],
    sort_order: 20,
  },
  {
    slug: 'start-a-scenario',
    title: 'Start a scenario',
    excerpt: 'Begin a Simulator run.',
    content: 'Open Scenarios and choose Start.',
    tags: ['app:simulator', 'kind:howto'],
    sort_order: 30,
  },
  {
    slug: 'module-switched-off',
    title: 'A module is switched off',
    excerpt: 'Why a menu is missing.',
    content: 'The organisation plan does not include this add-on, or Admin has switched it off.',
    tags: ['app:all', 'kind:troubleshoot'],
    sort_order: 40,
  },
]

describe('helpSearch (v1366)', () => {
  it('expands cannot-log-in synonyms', () => {
    const tokens = expandHelpQuery("can't log in")
    expect(tokens).toEqual(expect.arrayContaining(['cannot', 'sign', 'in']))
  })

  it('finds an article from body text', () => {
    const hits = searchHelpCatalogue(articles, 'invitation email', { app: 'platform' })
    expect(hits.map((a) => a.slug)).toContain('invite-a-member')
  })

  it('ranks a title match above a body-only match', () => {
    const hits = searchHelpCatalogue(articles, 'invite', { app: 'platform' })
    expect(hits[0].slug).toBe('invite-a-member')
  })

  it('hides Simulator-only articles from Platform search', () => {
    const hits = searchHelpCatalogue(articles, 'scenario', { app: 'platform' })
    expect(hits.map((a) => a.slug)).not.toContain('start-a-scenario')
  })

  it('matches greyed-out to module switched off', () => {
    const hits = searchHelpCatalogue(articles, 'module greyed out', { app: 'platform' })
    expect(hits.map((a) => a.slug)).toContain('module-switched-off')
  })

  it('treats articles with no app tag as visible in every app', () => {
    expect(articleMatchesApp({ tags: ['kind:faq'] }, 'planner')).toBe(true)
  })
})
