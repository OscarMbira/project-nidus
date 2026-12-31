/* global URLSearchParams */
/** v1370 — Twilio callback signature (messaging-status). */
import { describe, expect, it } from 'vitest'
import { createHmac } from 'node:crypto'
import { sameText, signatureBase, twilioSignature, verifyTwilioSignature } from '../twilioSignature.js'

const URL_ = 'https://project.example/functions/v1/messaging-status'
const PARAMS = new URLSearchParams({ MessageStatus: 'delivered', MessageSid: 'SM123', AccountSid: 'AC1', To: '+442079460123' })

describe('twilio signature', () => {
  it('builds the base string from the URL and the parameters sorted by name', () => {
    expect(signatureBase(URL_, PARAMS)).toBe(`${URL_}AccountSidAC1MessageSidSM123MessageStatusdeliveredTo+442079460123`)
  })

  it('matches HMAC-SHA1 base64 of that string with the auth token', async () => {
    const expected = createHmac('sha1', 'tok').update(signatureBase(URL_, PARAMS)).digest('base64')
    expect(await twilioSignature('tok', URL_, PARAMS)).toBe(expected)
  })

  it('accepts the right signature and refuses a wrong one, a missing header or a missing token', async () => {
    const good = createHmac('sha1', 'tok').update(signatureBase(URL_, PARAMS)).digest('base64')
    expect(await verifyTwilioSignature('tok', URL_, PARAMS, good)).toBe(true)
    expect(await verifyTwilioSignature('tok', URL_, PARAMS, good.replace(/.$/, good.endsWith('A') ? 'B' : 'A'))).toBe(false)
    expect(await verifyTwilioSignature('tok', URL_, PARAMS, null)).toBe(false)
    expect(await verifyTwilioSignature('', URL_, PARAMS, good)).toBe(false)
    const tampered = new URLSearchParams(PARAMS)
    tampered.set('MessageStatus', 'failed')
    expect(await verifyTwilioSignature('tok', URL_, tampered, good)).toBe(false)
  })

  it('compares in constant time and treats empty as different', () => {
    expect(sameText('abc', 'abc')).toBe(true)
    expect(sameText('abc', 'abd')).toBe(false)
    expect(sameText('', '')).toBe(false)
  })
})
