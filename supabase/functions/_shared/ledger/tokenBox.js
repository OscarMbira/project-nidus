/**
 * v1374 — sealed ledger tokens (plan decision 1): the shared sealer (_shared/crypto/tokenBox.js, v1375) bound to
 * the Edge Function secret LEDGER_TOKEN_KEY. Only ledger-connect and the background worker hold the key.
 */
import { makeTokenBox } from '../crypto/tokenBox.js'

const box = makeTokenBox('LEDGER_TOKEN_KEY', 'ledger token')

export const importKey = box.importKey
export const seal = box.seal
export const open = box.open
