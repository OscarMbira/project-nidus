/**
 * Stakeholder Monitoring Page – Platform (Monitor).
 */

import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, BarChart3 } from 'lucide-react'
import StakeholderMonitoringDashboard from '../../components/stakeholders/StakeholderMonitoringDashboard'
import { useCurrentProject } from '../../lib/CurrentProjectContext'

export default function StakeholderMonitoringPage() {
  const navigate = useNavigate()
  const { projects: assignedProjects, currentProjectId, loading: projectCtxLoading } = useCurrentProject()
  const [projectId, setProjectId] = useState('')
  const projects = assignedProjects.map((p) => ({
    id: p.projectId,
    project_name: p.projectName,
    project_code: p.projectCode,
  }))

  useEffect(() => {
    if (projectCtxLoading || projectId || !currentProjectId) return
    setProjectId(currentProjectId)
  }, [projectCtxLoading, currentProjectId, projectId])

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <div className="mb-6 flex flex-wrap items-center gap-4">
        <button aria-label="Back" onClick={() => navigate(-1)} className="p-2 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg">
          <ArrowLeft className="h-5 w-5 text-gray-600 dark:text-gray-400" />
        </button>
        <div className="flex-1">
          <h1 className="text-3xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
            <BarChart3 className="h-8 w-8 text-teal-500" />
            Stakeholder Monitoring
          </h1>
          <p className="mt-1 text-gray-600 dark:text-gray-400">Monitor engagement and attitude</p>
        </div>
      </div>

      <div className="mb-4">
        <label data-help="exempt" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Project</label>
        <select value={projectId} onChange={(e) => setProjectId(e.target.value)} className="w-full max-w-md px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white">
          <option value="">Select project</option>
          {projects.map(p => (<option key={p.id} value={p.id}>{p.project_name} {p.project_code ? `(${p.project_code})` : ''}</option>))}
        </select>
      </div>

      <StakeholderMonitoringDashboard projectId={projectId} />
    </div>
  )
}
