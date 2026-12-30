/**
 * v1368 — "Benefits due" home card (B6). Shows how many of the person's benefits after closure need a
 * measurement or a decision now, and opens My benefits filtered (rule 64). Renders nothing while the module is
 * off, or when the person owns no benefits after closure.
 */
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { TrendingUp } from 'lucide-react'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { useModuleAccess } from '@nidus/shared/hooks/useModuleAccess'
import { countNeedingAction, filterRows, getMyBenefits, myBenefitsPath } from '@nidus/shared/services/benefitsAfterClosureService'
import DashboardStatCard from '../DashboardStatCard'

export default function BenefitsDueCard({ className = '' }) {
  const { db, app } = useAppConfig()
  const navigate = useNavigate()
  const { available } = useModuleAccess('benefits_after_closure')
  const [rows, setRows] = useState(null)

  useEffect(() => {
    if (!available) return undefined
    let cancelled = false
    getMyBenefits(db).then((d) => { if (!cancelled) setRows(d?.rows || []) }).catch(() => { if (!cancelled) setRows([]) })
    return () => { cancelled = true }
  }, [db, available])

  if (!available || !rows || rows.length === 0) return null
  const due = countNeedingAction(rows)
  const overdue = filterRows(rows, 'overdue').length
  return (
    <div className={className}>
      <DashboardStatCard
        label={overdue ? `Benefits to measure (${overdue} overdue)` : 'Benefits to measure'}
        value={due}
        icon={TrendingUp}
        iconClassName={overdue ? 'text-red-500 dark:text-red-400' : 'text-blue-500 dark:text-blue-400'}
        onClick={() => navigate(myBenefitsPath(app, overdue ? 'overdue' : 'due'))}
      />
    </div>
  )
}
