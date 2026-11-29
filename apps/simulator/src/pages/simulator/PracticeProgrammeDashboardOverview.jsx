/**
 * Practice Programme Dashboard Overview (Simulator)
 * Mirrors Platform Programme Dashboard: portfolio-level metrics, 0 when no data, single-query load.
 * Route: /simulator/practice-programme/dashboard
 */

import { useState, useEffect, useMemo, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { BarChart3, Layers, Target, TrendingUp, CheckCircle, Activity, GitBranch, DollarSign } from 'lucide-react'
import DashboardStatCard from '@nidus/ui/DashboardStatCard'
import QraRollupPanel from '@nidus/planning/screens/qra/QraRollupPanel.jsx'
import { simDb } from '../../services/supabase/supabaseClient'
import { getPracticeProgrammesForDashboard } from '../../services/sim/practicePortfolioService'

export default function PracticeProgrammeDashboardOverview() {
  const navigate = useNavigate()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [rollups, setRollups] = useState([])
  const cancelledRef = useRef(false)

  useEffect(() => {
    cancelledRef.current = false
    setError(null)
    setLoading(true)

    getPracticeProgrammesForDashboard()
      .then((res) => {
        if (!cancelledRef.current && res.success) setRollups(res.data || [])
        if (!cancelledRef.current && !res.success) setError(res.error || 'Failed to load dashboard')
        if (!cancelledRef.current) setLoading(false)
      })
      .catch((err) => {
        if (!cancelledRef.current) {
          setError(err.message || 'Failed to load programme dashboard')
          setRollups([])
          setLoading(false)
        }
      })

    return () => { cancelledRef.current = true }
  }, [])

  const metrics = useMemo(() => {
    const list = rollups || []
    const totalProgrammes = list.length
    const totalProjects = list.reduce((s, r) => s + (Number(r.total_projects_count) || 0), 0)
    const activeProjects = list.reduce((s, r) => s + (Number(r.active_projects_count) || 0), 0)
    const progressPct = list.length
      ? list.reduce((s, r) => s + (Number(r.overall_progress_percentage) || 0), 0) / list.length
      : 0
    const healthPct = list.length
      ? list.reduce((s, r) => s + (Number(r.overall_health_score) || 0), 0) / list.length
      : 0
    const totalBudget = list.reduce((s, r) => s + (Number(r.total_budget) || 0), 0)
    const totalAllocated = list.reduce((s, r) => s + (Number(r.allocated_budget) || 0), 0)

    return {
      totalProgrammes,
      totalProjects,
      activeProjects,
      completedProjects: 0,
      benefitsRealizationPct: 0,
      avgProgressPct: progressPct,
      avgHealthPct: healthPct,
      totalBudget,
      totalSpent: totalAllocated,
    }
  }, [rollups])

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-400 mx-auto mb-4" />
          <p className="text-gray-600 dark:text-gray-400">Loading programme dashboard...</p>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="mb-8">
          <div className="flex items-center gap-3 mb-2">
            <BarChart3 className="h-8 w-8 text-blue-500" />
            <h1 className="text-3xl font-bold text-gray-900 dark:text-gray-100">Programme Dashboard</h1>
          </div>
          <p className="text-gray-600 dark:text-gray-400">
            Portfolio-level overview of programme health, progress, and benefits (Simulator).
          </p>
        </div>

        {error && (
          <div className="mb-4 bg-red-100 dark:bg-red-900/30 border border-red-700 text-red-200 rounded-lg p-4 text-sm">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6 gap-4 mb-8">
          <DashboardStatCard label="Total Programmes" value={metrics.totalProgrammes} description={`${metrics.activeProjects} active projects across programmes`} icon={Layers} iconClassName="text-blue-500" />
          <DashboardStatCard label="Total Projects" value={metrics.totalProjects} description={`${metrics.activeProjects} active`} icon={Target} iconClassName="text-blue-700 dark:text-blue-400" />
          <DashboardStatCard label="Avg. Progress" value={`${Math.round(metrics.avgProgressPct)}%`} description="Across all programmes" icon={TrendingUp} iconClassName="text-green-700 dark:text-green-400" />
          <DashboardStatCard label="Benefits Realized" value="0%" description="No benefits in simulator" icon={CheckCircle} iconClassName="text-emerald-400" />
          <DashboardStatCard label="Avg. Health Score" value={`${Math.round(metrics.avgHealthPct)}%`} description="Programme health" icon={Activity} iconClassName="text-amber-700 dark:text-amber-400" />
          <DashboardStatCard label="Budget (Allocated)" value={metrics.totalBudget > 0 ? `${Number(metrics.totalSpent).toLocaleString()} / ${Number(metrics.totalBudget).toLocaleString()}` : '0'} description={metrics.totalBudget > 0 ? 'Allocated vs total budget' : 'No budget data'} icon={DollarSign} iconClassName="text-gray-700 dark:text-gray-300" />
        </div>

        <QraRollupPanel
          db={simDb}
          linkTable="practice_programme_projects"
          parentColumn="practice_programme_id"
          projectColumn="practice_project_id"
          projectTable="practice_projects"
          parentIds={rollups.map((row) => row.id)}
          analysisPath={(row) => `/simulator/risk-analysis?projectId=${encodeURIComponent(row.project_code || row.project_id)}`}
        />

        {rollups.length === 0 ? (
          <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-8 text-center">
            <Layers className="h-12 w-12 text-gray-600 mx-auto mb-3" />
            <h3 className="text-lg font-semibold text-gray-700 dark:text-gray-300 mb-1">No Programmes Yet</h3>
            <p className="text-gray-500 dark:text-gray-400 text-sm mb-4">
              Create programmes to see per-programme breakdown here.
            </p>
            <button
              onClick={() => navigate('/simulator/practice-programme/create')}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm"
            >
              Create Programme
            </button>
          </div>
        ) : (
          <>
            <h2 className="text-lg font-semibold text-gray-800 dark:text-gray-200 mb-4 flex items-center gap-2">
              <GitBranch className="h-5 w-5 text-blue-500" />
              By Programme
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {rollups.map((row, index) => (
                <div
                  key={row.id}
                  onClick={() => navigate(`/simulator/practice-programme/${row.id}`)}
                  className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-6 hover:border-blue-500 transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
                      {row.programme_name || 'Unnamed Programme'}
                    </h3>
                    {row.programme_code && (
                      <span className="text-xs px-2 py-1 rounded bg-blue-100 dark:bg-blue-900/40 text-blue-200">
                        {row.programme_code}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mb-4">
                    {row.total_projects_count || 0} projects • {row.active_projects_count || 0} active
                  </p>
                  <div className="space-y-2 text-sm text-gray-700 dark:text-gray-300">
                    <div className="flex items-center justify-between">
                      <span>Progress</span>
                      <span className="font-semibold">
                        {Math.round(Number(row.overall_progress_percentage) || 0)}%
                      </span>
                    </div>
                    <div className="w-full h-2 bg-gray-100 dark:bg-gray-700 rounded-full overflow-hidden">
                      <div
                        className="h-2 bg-green-500 rounded-full"
                        style={{ width: `${Math.min(100, Math.max(0, Number(row.overall_progress_percentage) || 0))}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between mt-1 text-xs text-gray-600 dark:text-gray-400">
                      <span>Health score</span>
                      <span>{Math.round(Number(row.overall_health_score) || 0)}%</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
