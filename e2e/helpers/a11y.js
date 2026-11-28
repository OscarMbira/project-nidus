/**
 * Accessibility scan (v1360 S0, gap G6): axe-core, WCAG 2.x A / AA rules.
 * A serious or critical violation fails (PRD acceptance: "No serious or critical axe violation on any crawled page").
 */
import AxeBuilder from '@axe-core/playwright'

export const BLOCKING_IMPACTS = ['critical', 'serious']

export async function scanA11y(page, { exclude = [] } = {}) {
  let builder = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
  for (const selector of exclude) builder = builder.exclude(selector)
  return summariseAxe(await builder.analyze())
}

/** Keep what the report needs: rule, impact, help text, how many elements, and up to three of them. */
export function summariseAxe(results) {
  const violations = (results?.violations || []).map((v) => ({
    id: v.id,
    impact: v.impact || 'minor',
    help: v.help,
    nodes: v.nodes?.length || 0,
    targets: (v.nodes || []).slice(0, 3).map((n) => [].concat(n.target).join(' ')),
    // e.g. 'insufficient color contrast of 2.9 (foreground color: #ffffff, background color: #10b981 …)'
    detail: String(v.nodes?.[0]?.any?.[0]?.message || v.nodes?.[0]?.failureSummary || '').slice(0, 240),
    html: String(v.nodes?.[0]?.html || '').slice(0, 200),
  }))
  const counts = { critical: 0, serious: 0, moderate: 0, minor: 0 }
  for (const v of violations) counts[v.impact] = (counts[v.impact] || 0) + 1
  const blocking = violations.filter((v) => BLOCKING_IMPACTS.includes(v.impact))
  return { counts, violations, blocking }
}
