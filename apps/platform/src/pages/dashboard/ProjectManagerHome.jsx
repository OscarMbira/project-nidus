/**
 * Project Manager Home (v982 Phase 5 — Role-Aware Home Pages)
 * Framework-composed replacement for pages/pm/PMDashboard.jsx's content — same widgets, same
 * data, same empty states, now assembled via DashboardFramework + PROJECT_MANAGER_HOME_WIDGETS
 * instead of one hand-built component. Mounted at the same `pm/dashboard` route (task C — the
 * route stays alive, it now points here instead of the old fixed component).
 */
import { Briefcase } from 'lucide-react'
import { useCurrentProject } from '../../lib/CurrentProjectContext'
import PMBoardMemberDashboard from '../pm/PMBoardMemberDashboard'
import DashboardFramework from '../../components/dashboard/DashboardFramework'
import { useDashboardViewerContext } from '../../components/dashboard/useDashboardViewerContext'
import { PROJECT_MANAGER_HOME_WIDGETS } from '../../components/dashboard/widgetRegistry'
import EarlyWarningBadge from '@nidus/ui/EarlyWarningBadge'
import { useEarlyWarningLevels } from '@nidus/shared/hooks/useEarlyWarningLevels'
import { useNavigate } from 'react-router-dom'
import LessonsPromptNotice from '@nidus/ui/lessonsToRisks/LessonsPromptNotice'
import BenefitsDueCard from '@nidus/ui/benefitsAfterClosure/BenefitsDueCard'

export default function ProjectManagerHome() {
  const { currentProjectId, currentProject, loading: projectLoading } = useCurrentProject()
  const navigate = useNavigate()
  const { context } = useDashboardViewerContext({ projectId: currentProjectId })
  // v1365 — early-warning level for the current project (nothing when the module is off).
  const { levels: earlyWarningLevels } = useEarlyWarningLevels(currentProjectId ? [currentProjectId] : [])
  const earlyWarningLevel = currentProjectId ? earlyWarningLevels[currentProjectId] : null

  const isBoardMemberOnly = !!currentProject?.isGovernanceOnly
  if (isBoardMemberOnly) {
    return <PMBoardMemberDashboard />
  }

  const dashboardTitle = currentProject?.roleDisplayName
    ? `${currentProject.roleDisplayName} Dashboard`
    : 'Project Manager Dashboard'
  const subtitle = currentProject
    ? `Project delivery, execution and control — ${currentProject.projectName}`
    : 'Project delivery, execution and control'

  if (!projectLoading && !currentProjectId) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">{dashboardTitle}</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">{subtitle}</p>
        </div>
        <div className="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 p-8 text-center">
          <Briefcase className="h-8 w-8 mx-auto text-gray-300 dark:text-gray-600 mb-2" />
          <p className="text-sm text-gray-500 dark:text-gray-400">
            You're not a member of any project yet — stats and quick actions will appear here once you are.
          </p>
        </div>
        {/* v1368 — benefit owners keep measuring after their project closed, even with no project now */}
        <BenefitsDueCard className="max-w-xs" />
      </div>
    )
  }

  const projectRef = currentProject?.projectCode || currentProjectId
  return (
    <div className="space-y-4">
    {/* v1367 — one-time notice: lessons from similar projects could become risks */}
    {projectRef && (
      <LessonsPromptNotice
        projectRef={projectRef}
        onOpen={() => navigate(`/pm/controls/risk-register?projectId=${encodeURIComponent(projectRef)}&view=lessons`)}
      />
    )}
    {/* v1368 — benefits after closure that need a measurement now (hidden when none / module off) */}
    <BenefitsDueCard className="max-w-xs" />
    <DashboardFramework
      widgets={PROJECT_MANAGER_HOME_WIDGETS}
      viewerContext={context}
      title={dashboardTitle}
      subtitle={subtitle}
      headerExtra={earlyWarningLevel ? (
        <EarlyWarningBadge
          level={earlyWarningLevel}
          size="md"
          to={`/pm/planning/early-warning?projectId=${encodeURIComponent(currentProject?.projectCode || currentProjectId)}`}
        />
      ) : null}
    />
    </div>
  )
}
