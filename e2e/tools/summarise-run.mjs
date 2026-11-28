#!/usr/bin/env node
/**
 * Group a gate run's problems by cause (v1360 S2 fix loop): the same failing query or accessibility issue on many
 * pages becomes one line with a page count, worst first.
 *
 *   node e2e/tools/summarise-run.mjs [run folder]   (default: the newest folder in test-results/prod-gate)
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { stepProblems } from '../helpers/report.js'

/** One key per cause: request path without query string / ids, console text without numbers, a11y rule + element. */
export function causeKey(text) {
  return String(text)
    .replace(/(https?:\/\/[^/\s]+)(\/[^\s?]*)\?\S*/g, '$1$2')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<id>')
    .replace(/\(\d+ elements?\)/, '')
    .replace(/insufficient color contrast of [\d.]+/, 'insufficient color contrast')
    .replace(/font size: [^,]+, font weight: \w+\)?/, '')
    .replace(/\b\d+(\.\d+)?\s?(ms|s)\b/g, '<t>')
    .trim()
}

export function summarise(records) {
  const causes = new Map()
  for (const r of records) {
    for (const s of r.steps || []) {
      const { errors } = stepProblems(s)
      for (const e of new Set(errors.map(causeKey))) {
        const c = causes.get(e) || { cause: e, pages: new Set(), example: s.url }
        c.pages.add(s.name.replace(/ — (light|dark|phone)$/, ''))
        causes.set(e, c)
      }
    }
  }
  return [...causes.values()].map((c) => ({ cause: c.cause, pages: c.pages.size, example: c.example })).sort((a, b) => b.pages - a.pages)
}

function main() {
  const root = path.join(process.cwd(), 'test-results', 'prod-gate')
  const dir = process.argv[2] || path.join(root, fs.readdirSync(root).sort().pop())
  const records = fs.readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(dir, d.name, 'record.json')))
    .map((d) => JSON.parse(fs.readFileSync(path.join(dir, d.name, 'record.json'), 'utf8')))
  const rows = summarise(records)
  console.log(`${path.basename(dir)}: ${rows.length} distinct problem(s)\n`)
  for (const r of rows) console.log(`${String(r.pages).padStart(4)} page(s)  ${r.cause.slice(0, 260)}${r.pages <= 3 ? `\n            e.g. ${r.example}` : ''}`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
