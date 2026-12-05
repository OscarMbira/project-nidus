import { describe, expect, it } from 'vitest'
import { baseValidateRow, runCommit, runDryRun, shouldProcessInBackground } from '../index.js'
import { DUPLICATE_MODES, IMPORT_ASYNC_ROW_THRESHOLD } from '../constants.js'
import { proposeFieldsFromNarrative, sectionizeNarrative } from '../fillFromFile.js'
import { buildCsvTemplate, buildJsonTemplate } from '../templateBuilder.js'
import { matchZipEntries } from '../zipMatch.js'
import { ENTITY_CATALOG } from '../entityCatalog.js'

describe('v1361 bulk import engine', () => {
  it('flags background processing above row threshold', () => {
    expect(shouldProcessInBackground({ rowCount: IMPORT_ASYNC_ROW_THRESHOLD })).toBe(true)
    expect(shouldProcessInBackground({ rowCount: 10, byteSize: 100 })).toBe(false)
  })

  it('validates required columns', () => {
    const cols = ENTITY_CATALOG.risks.columns
    const ok = baseValidateRow({ risk_title: 'Vendor delay' }, cols)
    expect(ok).toEqual([])
    const bad = baseValidateRow({}, cols)
    expect(bad.some((e) => /risk title/i.test(e))).toBe(true)
  })

  it('dry-run then commit insert/skip/update paths', async () => {
    const store = new Map()
    const adapter = {
      validateRow: (row) => ({
        status: row.risk_title ? 'pass' : 'fail',
        errors: row.risk_title ? [] : ['risk_title is required'],
        normalized: row,
      }),
      findExisting: async (row) => (store.has(row.risk_title) ? { id: store.get(row.risk_title), displayId: row.risk_title } : null),
      commitRow: async (row, ctx) => {
        if (ctx.action === 'update') {
          return { status: 'updated', recordId: ctx.existingId, displayId: row.risk_title }
        }
        const id = `id-${store.size + 1}`
        store.set(row.risk_title, id)
        return { status: 'inserted', recordId: id, displayId: row.risk_title }
      },
    }

    const first = await runDryRun({
      adapter,
      rows: [{ risk_title: 'A' }, { risk_title: '' }],
      duplicateMode: DUPLICATE_MODES.INSERT,
    })
    expect(first.summary.pass).toBe(1)
    expect(first.summary.fail).toBe(1)

    const committed = await runCommit({ adapter, dryRunResults: first.results.filter((r) => r.status === 'pass') })
    expect(committed.summary.inserted).toBe(1)

    const second = await runDryRun({
      adapter,
      rows: [{ risk_title: 'A' }],
      duplicateMode: DUPLICATE_MODES.SKIP,
    })
    expect(second.results[0].status).toBe('skip')
  })

  it('builds legend templates for csv and json', () => {
    const cols = ENTITY_CATALOG.contacts.columns.slice(0, 3)
    const csv = buildCsvTemplate({ title: 'Contacts', columns: cols })
    expect(csv).toContain('DATA DICTIONARY')
    expect(csv).toContain('contact_name')
    const json = JSON.parse(buildJsonTemplate({ title: 'Contacts', columns: cols }))
    expect(json.DATA_DICTIONARY.length).toBe(3)
    expect(Array.isArray(json.rows)).toBe(true)
  })

  it('matches zip entries by stem key and reports orphans', () => {
    const result = matchZipEntries(
      [
        { name: 'RSK-0001.pdf', data: new Uint8Array([1]), size: 1 },
        { name: 'unknown.docx', data: new Uint8Array([2]), size: 1 },
      ],
      [{ id: 'uuid-1', keys: ['RSK-0001', 'risk one'] }],
    )
    expect(result.matched).toHaveLength(1)
    expect(result.matched[0].recordId).toBe('uuid-1')
    expect(result.orphans).toContain('unknown.docx')
  })

  it('proposes structured doc fields from narrative headings', () => {
    const text = `OBJECTIVES:\nDeliver the platform upgrade.\n\nSCOPE:\nIn scope: core APIs.\n`
    const sections = sectionizeNarrative(text)
    expect(sections.length).toBeGreaterThan(0)
    const { proposed } = proposeFieldsFromNarrative(text, ENTITY_CATALOG.charter_brief.documentFields)
    expect(proposed.project_objectives || proposed.project_scope).toBeTruthy()
  })
})
