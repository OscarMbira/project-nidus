/**
 * v1363 Step 0 — does the signed-in person have this add-on module in the current app?
 *
 *   const { available, allowance, loading } = useModuleAccess('early_warning')
 *
 * Reads the app from AppConfigContext and the shared, cached loadModuleAccess() (one server call per
 * page load for all modules). Fail-closed: `available` is false while loading and on any error.
 * The server re-checks in every module RPC (public.module_available / sim.module_available), so this
 * hook only decides what to show.
 */
import { useEffect, useState } from 'react'
import { useAppConfig } from '../context/AppConfigContext.jsx'
import { EMPTY_MODULE_ACCESS, isModuleAvailable, loadModuleAccess } from '../services/moduleAccessService.js'

export function useModuleAccess(code) {
  const { app } = useAppConfig()
  const [state, setState] = useState({ access: EMPTY_MODULE_ACCESS, loading: true })

  useEffect(() => {
    let cancelled = false
    loadModuleAccess(app).then((access) => {
      if (!cancelled) setState({ access, loading: false })
    })
    return () => { cancelled = true }
  }, [app])

  return {
    loading: state.loading,
    available: isModuleAvailable(state.access, code),
    allowance: state.access.allowances?.[code] ?? null,
    access: state.access,
  }
}

export default useModuleAccess
