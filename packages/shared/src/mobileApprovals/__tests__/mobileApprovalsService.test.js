/** v1370 — service: function names and arguments, errors, latest status update. */
import { describe, expect, it, vi } from 'vitest'
import * as api from '../mobileApprovalsService.js'

const dbWith = (data, error = null) => ({ rpc: vi.fn(async () => ({ data, error })) })

describe('mobileApprovalsService', () => {
  it('calls the same-named function in either schema with the right arguments', async () => {
    const db = dbWith({ decision: 'approved' })
    await api.decide(db, 'mandate', 'M-1', 'approve', 'Fits the business case')
    expect(db.rpc).toHaveBeenCalledWith('mobile_approvals_decide', { p_type: 'mandate', p_ref: 'M-1', p_decision: 'approve', p_justification: 'Fits the business case' })
    await api.createStatusUpdate(db, 'p1', 'amber', 'Late')
    expect(db.rpc).toHaveBeenLastCalledWith('project_status_update_create', { p_project: 'p1', p_rag: 'amber', p_note: 'Late' })
    await api.createQuickDraft(db, 'p1', 'risk', 'T', 'D')
    expect(db.rpc).toHaveBeenLastCalledWith('mobile_approvals_quick_draft', { p_project: 'p1', p_kind: 'risk', p_title: 'T', p_description: 'D' })
    await api.startNumber(db, '+442079460123', 'sms')
    expect(db.rpc).toHaveBeenLastCalledWith('mobile_approvals_number_start', { p_phone: '+442079460123', p_channel: 'sms' })
  })

  it('throws the server message', async () => {
    await expect(api.getInbox(dbWith(null, { message: 'Please sign in.', code: '42501' }))).rejects.toThrow('Please sign in.')
  })

  it('returns the newest status update, or nothing when the module is off', async () => {
    expect(await api.getLatestStatusUpdate(dbWith([{ id: 'a' }, { id: 'b' }]), 'p1')).toEqual({ id: 'a' })
    expect(await api.getLatestStatusUpdate(dbWith(null, { message: 'off' }), 'p1')).toBeNull()
    expect(await api.getLatestStatusUpdate(dbWith([]), null)).toBeNull()
  })
})
