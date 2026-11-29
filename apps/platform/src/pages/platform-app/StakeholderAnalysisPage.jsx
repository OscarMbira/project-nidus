/**
 * Stakeholder Analysis Page – Platform (Understand + Analyse)
 */

import { useState, useEffect } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { ArrowLeft, Target, List, Plus, Trash2 } from 'lucide-react'
import { getStakeholders, getStakeholderAnalysis, saveStakeholderAnalysis, deleteStakeholderAnalysis } from '../../services/stakeholderService'
import PowerInterestMatrix from '../../components/stakeholders/PowerInterestMatrix'
import ExportListMenu from '@nidus/ui/ExportListMenu'
import { RowActionButton } from '@nidus/ui'
import { TableRowNumberHeader, TableRowNumberCell } from '@nidus/ui/Table'
import { useCurrentProject } from '../../lib/CurrentProjectContext'
import { getDisplayRowNumber } from '@nidus/shared/utils/tableRowNumberUtils'
import { platformDb } from '../../services/supabaseClient'
import StakeholderAvatar from '@nidus/ui/StakeholderAvatar'

export default function StakeholderAnalysisPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const { projects: assignedProjects, currentProjectId, loading: projectCtxLoading } = useCurrentProject()
  const [projectId, setProjectId] = useState(() => (location.state && location.state.projectId) || '')
  const projects = assignedProjects.map((p) => ({
    id: p.projectId,
    project_name: p.projectName,
    project_code: p.projectCode,
  }))
  const [stakeholders, setStakeholders] = useState([])
  const [analysis, setAnalysis] = useState([])
  const [view, setView] = useState('matrix')
  const [deleting, setDeleting] = useState(null)
  const [pendingStakeholderId, setPendingStakeholderId] = useState(() => (location.state && location.state.stakeholderId) || null)
  const [analysisLoaded, setAnalysisLoaded] = useState(false)

  useEffect(() => {
    if (projectCtxLoading || projectId || !currentProjectId) return
    setProjectId(currentProjectId)
  }, [projectCtxLoading, currentProjectId, projectId])

  useEffect(() => {
    if (projectId) {
      setAnalysisLoaded(false)
      loadStakeholders()
      loadAnalysis().then(() => setAnalysisLoaded(true))
    } else {
      setStakeholders([])
      setAnalysis([])
      setAnalysisLoaded(false)
    }
  }, [projectId])

  // Clear nav state so refresh doesn’t re-open form
  useEffect(() => {
    if (location.state?.projectId || location.state?.stakeholderId) {
      navigate(location.pathname, { replace: true, state: {} })
    }
  }, [])

  useEffect(() => {
    if (!pendingStakeholderId || !analysisLoaded || !projectId) return
    const record = analysis.find(a => a.stakeholder_id === pendingStakeholderId)
    if (record?.id) {
      navigate(`/platform/stakeholders/analysis/edit/${record.id}`, { replace: true, state: { projectId } })
    } else {
      navigate('/platform/stakeholders/analysis/new', { replace: true, state: { projectId, stakeholderId: pendingStakeholderId } })
    }
  }, [pendingStakeholderId, analysisLoaded, projectId, analysis, navigate])

  const loadStakeholders = async () => {
    if (!projectId) return
    try {
      const data = await getStakeholders({ project_id: projectId })
      setStakeholders(data || [])
    } catch (e) {
      console.error(e)
    }
  }

  const loadAnalysis = async () => {
    if (!projectId) return
    try {
      const data = await getStakeholderAnalysis({ project_id: projectId })
      setAnalysis(data || [])
      return data || []
    } catch (e) {
      console.error(e)
      return []
    }
  }

  const openAnalysisForm = (record, stakeholderId) => {
    if (record?.id) {
      navigate(`/platform/stakeholders/analysis/edit/${record.id}`, { state: { projectId } })
      return
    }
    navigate('/platform/stakeholders/analysis/new', { state: { projectId, stakeholderId: stakeholderId || '' } })
  }

  const handleDelete = async (record) => {
    if (!window.confirm(`Delete analysis for ${record.stakeholder?.stakeholder_name || 'this stakeholder'}?`)) return
    try {
      setDeleting(record.id)
      await deleteStakeholderAnalysis(record.id)
      loadAnalysis()
    } catch (e) {
      alert(e.message)
    } finally {
      setDeleting(null)
    }
  }

  const exportColumns = [
    { key: 'stakeholder_name', label: 'Stakeholder' },
    { key: 'power_level', label: 'Power' },
    { key: 'interest_level', label: 'Interest' },
    { key: 'matrix_quadrant', label: 'Quadrant' },
    { key: 'current_attitude', label: 'Attitude' },
    { key: 'engagement_priority', label: 'Priority' },
  ]

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <div className="mb-6 flex flex-wrap items-center gap-4">
        <button aria-label="Back" onClick={() => navigate(-1)} className="p-2 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg">
          <ArrowLeft className="h-5 w-5 text-gray-600 dark:text-gray-400" />
        </button>
        <div className="flex-1">
          <h1 className="text-3xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
            <Target className="h-8 w-8 text-amber-500" />
            Stakeholder Analysis
          </h1>
          <p className="mt-1 text-gray-600 dark:text-gray-400">Power/interest matrix and attitude analysis</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => setView('matrix')} className={`flex items-center gap-2 px-3 py-2 rounded-lg ${view === 'matrix' ? 'bg-blue-600 text-white' : 'bg-gray-200 dark:bg-gray-700'}`}><Target className="h-4 w-4" /> Matrix</button>
          <button onClick={() => setView('list')} className={`flex items-center gap-2 px-3 py-2 rounded-lg ${view === 'list' ? 'bg-blue-600 text-white' : 'bg-gray-200 dark:bg-gray-700'}`}><List className="h-4 w-4" /> List</button>
          <ExportListMenu
            columns={exportColumns}
            data={analysis.map(a => ({
              stakeholder_name: a.stakeholder?.stakeholder_name || '',
              power_level: a.power_level,
              interest_level: a.interest_level,
              matrix_quadrant: a.matrix_quadrant || '',
              current_attitude: a.current_attitude || '',
              engagement_priority: a.engagement_priority || '',
            }))}
            baseFilename="Stakeholder-Analysis"
            disabled={!analysis.length}
          />
          <button onClick={() => openAnalysisForm(null)} disabled={!projectId} className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg font-medium disabled:opacity-50"><Plus className="h-5 w-5" /> Add Analysis</button>
        </div>
      </div>

      <div className="mb-4">
        <label data-help="exempt" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Project</label>
        <select aria-label="Project" value={projectId} onChange={(e) => setProjectId(e.target.value)} className="w-full max-w-md px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white">
          <option value="">Select project</option>
          {projects.map(p => (<option key={p.id} value={p.id}>{p.project_name} {p.project_code ? `(${p.project_code})` : ''}</option>))}
        </select>
      </div>

      {!projectId ? (
        <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-12 text-center text-gray-500 dark:text-gray-400">Select a project.</div>
      ) : view === 'matrix' ? (
        <PowerInterestMatrix
          projectId={projectId}
          stakeholders={stakeholders}
          refreshTrigger={analysis.length}
          onStakeholderClick={(id) => navigate(`/platform/stakeholders/register/view/${id}`)}
          onEditAnalysis={({ stakeholderId: sid }) => {
            const record = analysis.find(a => a.stakeholder_id === sid)
            openAnalysisForm(record, sid)
          }}
          onReposition={async (item, { power_level, interest_level, matrix_quadrant }) => {
            try {
              const payload = {
                project_id: projectId,
                stakeholder_id: item.stakeholder_id || item.stakeholder?.id,
                power_level,
                interest_level,
                matrix_quadrant,
                ...(item.id && {
                  current_attitude: item.current_attitude,
                  desired_attitude: item.desired_attitude,
                  legitimacy_level: item.legitimacy_level,
                  urgency_level: item.urgency_level,
                  salience_class: item.salience_class,
                }),
              }
              await saveStakeholderAnalysis(payload, item.id)
              loadAnalysis()
            } catch (e) {
              console.error(e)
              alert(e?.message || 'Failed to update position')
            }
          }}
        />
      ) : (
        <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 overflow-hidden">
          <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
            <thead className="bg-gray-50 dark:bg-gray-700">
              <tr>
                <TableRowNumberHeader className="!normal-case" />
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase">Stakeholder</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase">Power</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase">Interest</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase">Quadrant</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase">Attitude</th>
                <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 dark:text-gray-300 uppercase">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
              {analysis.map((a, index) => (
                <tr key={a.id} className="hover:bg-gray-50 dark:hover:bg-gray-700">
                  <TableRowNumberCell number={getDisplayRowNumber(index)} />
                  <td className="px-6 py-4 text-sm text-gray-900 dark:text-white">
                    <span className="inline-flex items-center gap-2">
                      <StakeholderAvatar db={platformDb} stakeholder={a.stakeholder} sizeClassName="h-7 w-7" />
                      {a.stakeholder?.stakeholder_name || '—'}
                    </span>
                  </td>
                  <td className="px-6 py-4 text-sm">{a.power_level ?? '—'}</td>
                  <td className="px-6 py-4 text-sm">{a.interest_level ?? '—'}</td>
                  <td className="px-6 py-4 text-sm capitalize">{a.matrix_quadrant?.replace('-', ' ') || '—'}</td>
                  <td className="px-6 py-4 text-sm">{a.current_attitude || '—'}</td>
                  <td className="px-6 py-4 text-right">
                    <RowActionButton
                      variant="edit"
                      label="Edit analysis"
                      onClick={() => openAnalysisForm(a)}
                    />
                    <RowActionButton
                      variant="delete"
                      label="Delete analysis"
                      onClick={() => handleDelete(a)}
                      disabled={deleting === a.id}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {analysis.length === 0 && <div className="p-8 text-center text-gray-500 dark:text-gray-400">No analysis records. Add one from the button above.</div>}
        </div>
      )}

    </div>
  )
}
