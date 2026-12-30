/**
 * v1366: every help_page_guides screen key in the seed must appear as a PageHelpLink screenKey.
 * Usage: node scripts/check-help-centre.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const seed = fs.readFileSync(path.join(root, 'SQL/v1697_help_centre_articles_seed.sql'), 'utf8')
const keys = [...seed.matchAll(/^\s+\('([a-z0-9.-]+)',\s+'[a-z0-9-]+',\s+'How to use this page'\)/gm)].map((m) => m[1])
if (!keys.length) {
  console.error('No page-help keys found in v1697 seed')
  process.exit(1)
}

const roots = ['apps', 'packages']
const files = []
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist') continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(full)
    else if (/\.(jsx|js)$/.test(entry.name)) files.push(full)
  }
}
for (const name of roots) walk(path.join(root, name))

const source = files.map((file) => fs.readFileSync(file, 'utf8')).join('\n')
const missing = keys.filter((key) => !source.includes(`screenKey="${key}"`) && !source.includes(`'${key}'`) && !source.includes(`"${key}"`))
if (missing.length) {
  console.error('Page help keys with no screen:', missing.join(', '))
  process.exit(1)
}
console.log(`Help centre page-help check passed (${keys.length} screens)`)
