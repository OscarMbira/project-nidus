import { useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import { getCurrentUserAccountId } from '@nidus/shared/utils/accountResolution'
import * as api from '../../../services/platform/planCollisionService'
import BackButton from '../../../components/BackButton.jsx'

/** PMO / portfolio — requires organisation context via ?orgId= or first linked org from user */
export default function PortfolioCollisionDashboard() {
  const [orgId, setOrgId] = useState('')
  const [alerts, setAlerts] = useState([])
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    ;(async () => {
      // v1360: users has no organisation_id (that query always failed, so the page never had an organisation);
      // the organisation is the current account (plan_collision_alerts.organisation_id → accounts.id).
      const accountId = await getCurrentUserAccountId().catch(() => null)
      if (accountId) setOrgId(accountId)
    })()
  }, [])

  const load = async () => {
    if (!orgId) return
    setLoading(true)
    try {
      const rows = await api.getCollisionAlerts(orgId)
      setAlerts(rows || [])
    } catch (e) {
      toast.error(e?.message || 'Failed to load alerts')
    } finally {
      setLoading(false)
    }
  }

  const detect = async () => {
    if (!orgId) return
    try {
      const n = await api.detectCollisions(orgId)
      toast.success(`Detection finished (${n ?? 0} alerts).`)
      load()
    } catch (e) {
      toast.error(e?.message || 'Detection failed')
    }
  }

  return (
    <div className="text-gray-900 dark:text-gray-100 px-4 py-6">
      <div className="max-w-5xl mx-auto">
        <BackButton />
        <h1 className="text-xl font-semibold text-gray-900 dark:text-white mb-2">Portfolio collision alerts</h1>
        <p className="text-gray-500 dark:text-gray-400 text-sm mb-4">PMO / portfolio view — resource overlaps across projects.</p>
        <div className="flex flex-wrap gap-2 items-center mb-4">
          <input
            value={orgId}
            onChange={(e) => setOrgId(e.target.value)}
            className="flex-1 min-w-[200px] rounded-lg bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-600 px-3 py-2 text-sm"
            placeholder="Organisation UUID"
          />
          <button type="button" onClick={load} className="rounded-lg bg-gray-50 dark:bg-gray-800 border border-gray-300 dark:border-gray-600 px-3 py-2 text-sm">
            Refresh
          </button>
          <button type="button" onClick={detect} className="rounded-lg bg-blue-600 hover:bg-blue-700 px-3 py-2 text-sm text-white">
            Detect collisions
          </button>
        </div>
        {loading && <p className="text-gray-500 dark:text-gray-400">Loading…</p>}
        <ul className="space-y-2">
          {alerts.map((a) => (
            <li key={a.id} className="rounded-lg border border-gray-200 dark:border-gray-700 p-3 text-sm bg-white dark:bg-gray-900/50">
              <span className="text-amber-700 dark:text-amber-400 capitalize">{a.collision_type}</span>
              <p className="text-gray-700 dark:text-gray-300 mt-1">{a.description}</p>
              <p className="text-gray-500 dark:text-gray-400 text-xs mt-1">{a.severity} · {a.status}</p>
            </li>
          ))}
        </ul>
        {!loading && alerts.length === 0 && orgId && <p className="text-gray-500 dark:text-gray-400 text-sm">No alerts.</p>}
      </div>
    </div>
  )
}
