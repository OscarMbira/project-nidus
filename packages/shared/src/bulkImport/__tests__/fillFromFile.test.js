import { describe, expect, it } from 'vitest'
import { proposeFieldsFromNarrative } from '../fillFromFile.js'
import { ENTITY_CATALOG } from '../entityCatalog.js'

describe('fillFromFile heuristics', () => {
  it('maps mandate-like headings', () => {
    const text = `PURPOSE:\nEstablish the programme office.\n\nAUTHORITY:\nSponsored by the Account Owner.\n`
    const { proposed } = proposeFieldsFromNarrative(text, ENTITY_CATALOG.mandate.documentFields)
    expect(proposed.purpose || proposed.authority).toBeTruthy()
  })
})
