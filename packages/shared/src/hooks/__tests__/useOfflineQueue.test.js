import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useOfflineQueue, OFFLINE_SAVE_MESSAGE } from '../useOfflineQueue'
import { useOnlineSave } from '../useOnlineSave'

describe('useOfflineQueue (v1369 F10)', () => {
  beforeEach(() => {
    vi.stubGlobal('navigator', { onLine: true })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('reflects offline state when navigator goes offline', () => {
    const { result, rerender } = renderHook(() => useOfflineQueue({ showOfflineToast: false }))

    expect(result.current.isOffline).toBe(false)
    expect(result.current.offlineMessage).toBeNull()

    act(() => {
      vi.stubGlobal('navigator', { onLine: false })
      window.dispatchEvent(new Event('offline'))
    })
    rerender()
    expect(result.current.isOffline).toBe(true)
    expect(result.current.offlineMessage).toBe(OFFLINE_SAVE_MESSAGE)
  })

  it('says honestly that the page needs a connection (nothing is queued)', () => {
    expect(OFFLINE_SAVE_MESSAGE).toBe('You are offline. This page needs a connection to save.')
    expect(OFFLINE_SAVE_MESSAGE).not.toMatch(/queue/i)
  })
})

describe('useOnlineSave (v1369 F10)', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('allows Save online and blocks it offline', () => {
    vi.stubGlobal('navigator', { onLine: true })
    const { result } = renderHook(() => useOnlineSave())
    expect(result.current.canSave).toBe(true)
    act(() => { window.dispatchEvent(new Event('offline')) })
    expect(result.current.canSave).toBe(false)
    expect(result.current.offlineMessage).toBe(OFFLINE_SAVE_MESSAGE)
    act(() => { window.dispatchEvent(new Event('online')) })
    expect(result.current.canSave).toBe(true)
  })

  it('treats Practise offline as no signal', () => {
    vi.stubGlobal('navigator', { onLine: true })
    const { result } = renderHook(() => useOnlineSave({ practiseOffline: true }))
    expect(result.current.canSave).toBe(false)
  })
})
