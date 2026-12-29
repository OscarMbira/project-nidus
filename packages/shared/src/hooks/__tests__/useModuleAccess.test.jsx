/** @vitest-environment jsdom */
import { describe, it, expect, vi } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'

vi.mock('@nidus/supabase', () => ({ platformDb: {} }))
vi.mock('../../services/moduleAccessService.js', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    loadModuleAccess: vi.fn().mockResolvedValue({ modules: { early_warning: true }, allowances: { early_warning: 250 }, hiddenMenuItemIds: [] }),
  }
})

import { AppConfigProvider } from '../../context/AppConfigContext.jsx'
import { loadModuleAccess } from '../../services/moduleAccessService.js'
import { useModuleAccess } from '../useModuleAccess.js'

const wrapper = (app) => ({ children }) => <AppConfigProvider app={app} db={{}}>{children}</AppConfigProvider>

describe('useModuleAccess', () => {
  it('is unavailable while loading, then follows the server for this app', async () => {
    const { result } = renderHook(() => useModuleAccess('early_warning'), { wrapper: wrapper('simulator') })
    expect(result.current.available).toBe(false)
    expect(result.current.loading).toBe(true)
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.available).toBe(true)
    expect(result.current.allowance).toBe(250)
    expect(loadModuleAccess).toHaveBeenCalledWith('simulator')
  })

  it('reports an unknown module as unavailable', async () => {
    const { result } = renderHook(() => useModuleAccess('delay_claims'), { wrapper: wrapper('platform') })
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.available).toBe(false)
    expect(result.current.allowance).toBe(null)
  })
})
