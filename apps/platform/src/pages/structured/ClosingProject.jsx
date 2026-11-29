import { useState, useEffect } from 'react';
import { RowActionButton } from '@nidus/ui';
import { useSuccessModal } from '@nidus/shared/hooks/useSuccessModal';
import { useNavigate, useSearchParams } from 'react-router-dom';

import { usePlatformProjectId } from '@nidus/shared/hooks/usePlatformProjectId.js'
import { platformProjectPath } from '@nidus/shared/utils/projectRouteParam'
import { supabase } from '../../services/supabaseClient';
import {
  FileX,
  LayoutDashboard,
  FileText,
  Lightbulb,
  ArrowRight,
  CheckCircle,
  ArrowLeft,
  Plus
} from 'lucide-react';
import {
  fetchProjectClosure,
  fetchEndProjectReport,
  fetchLessonsLearned,
  fetchFollowOnActions,
  fetchProjectHandover,
  deleteProjectHandover
} from '../../services/closingProjectService';
import ProjectClosureDashboard from '../../components/structured/closing/ProjectClosureDashboard';
import EndProjectReportForm from '../../components/structured/closing/EndProjectReportForm';
import LessonsLearnedForm from '../../components/structured/closing/LessonsLearnedForm';
import LessonsLearnedList from '../../components/structured/closing/LessonsLearnedList';
import FollowOnActionsList from '../../components/structured/closing/FollowOnActionsList';

export default function ClosingProject() {
  const { projectId, routeKey } = usePlatformProjectId();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState('dashboard');
  const [project, setProject] = useState(null);
  const [loading, setLoading] = useState(true);

  // Data states
  const [closure, setClosure] = useState(null);
  const [endReport, setEndReport] = useState(null);
  const [lessons, setLessons] = useState([]);
  const [actions, setActions] = useState([]);
  const [handover, setHandover] = useState(null);
  const [deletingHandover, setDeletingHandover] = useState(false);
  const [handoverError, setHandoverError] = useState('');
  const { showSuccess, modal: successModal } = useSuccessModal();

  // Modal states
  const [showEndReportForm, setShowEndReportForm] = useState(false);
  const [showLessonForm, setShowLessonForm] = useState(false);

  // Edit states
  const [editingLesson, setEditingLesson] = useState(null);

  useEffect(() => {
    if (projectId) {
      loadProjectData();
      loadClosingData();
    }
  }, [projectId]);

  // Deep links for the sidebar's Project Closure leaves (taxonomy §3).
  // Checklist / outstanding / handover / report stay as tabs on this page.
  // Final Acceptance (?section=approval) and Benefits Transition (?section=benefits)
  // open the closure form page.
  useEffect(() => {
    const tab = searchParams.get('tab');
    const section = searchParams.get('section');
    if (tab) setActiveTab(tab);
    if ((section === 'approval' || section === 'benefits') && routeKey) {
      navigate(
        `${platformProjectPath(routeKey, 'closure', 'form')}?section=${encodeURIComponent(section)}`,
        { replace: true }
      );
    }
  }, [searchParams, routeKey, navigate]);

  const loadProjectData = async () => {
    try {
      const { data, error } = await supabase
        .from('projects')
        .select('id, project_name, project_code')
        .eq('id', projectId)
        .maybeSingle();

      if (error) throw error;
      setProject(data);
    } catch (error) {
      console.error('Error loading project:', error);
    }
  };

  const loadClosingData = async () => {
    try {
      setLoading(true);
      const [closureData, reportData, lessonsData, actionsData, handoverData] = await Promise.all([
        fetchProjectClosure(projectId),
        fetchEndProjectReport(projectId),
        fetchLessonsLearned(projectId),
        fetchFollowOnActions(projectId),
        fetchProjectHandover(projectId)
      ]);

      setClosure(closureData);
      setEndReport(reportData);
      setLessons(lessonsData);
      setActions(actionsData);
      setHandover(handoverData);
    } catch (error) {
      console.error('Error loading closing data:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleBack = () => {
    navigate(`/projects/${projectId}`);
  };

  const openClosureForm = () => {
    navigate(platformProjectPath(routeKey || project?.project_code || projectId, 'closure', 'form'));
  };

  const handleEndReportSuccess = () => {
    loadClosingData();
    setShowEndReportForm(false);
  };

  const handleLessonSuccess = () => {
    loadClosingData();
    setShowLessonForm(false);
    setEditingLesson(null);
  };

  const openHandover = (mode = 'view') => {
    const segments = ['closure', 'handover'];
    if (mode === 'edit') segments.push('edit');
    navigate(platformProjectPath(routeKey || project?.project_code || projectId, ...segments));
  };

  const handleDeleteHandover = async () => {
    if (!handover?.id || deletingHandover) return;
    if (!window.confirm('Delete this project handover?')) return;
    try {
      setDeletingHandover(true);
      setHandoverError('');
      await deleteProjectHandover(handover.id);
      const recordId = handover.handover_reference || handover.handover_title || 'Handover';
      setHandover(null);
      showSuccess({
        recordId,
        operation: 'deleted',
        onOk: () => loadClosingData(),
      });
    } catch (error) {
      console.error('Error deleting handover:', error);
      setHandoverError(error.message || 'Could not delete the handover');
    } finally {
      setDeletingHandover(false);
    }
  };

  const handleEditLesson = (lesson) => {
    setEditingLesson(lesson);
    setShowLessonForm(true);
  };

  const openAction = (action, mode = 'view') => {
    const key = action?.action_reference || action?.id || 'create';
    const segments = ['closure', 'actions', key];
    if (action && mode === 'edit') segments.push('edit');
    navigate(platformProjectPath(routeKey || project?.project_code || projectId, ...segments));
  };

  const tabs = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'closure', label: 'Closure', icon: FileX },
    { id: 'end-report', label: 'End Report', icon: FileText },
    { id: 'lessons', label: 'Lessons Learned', icon: Lightbulb },
    { id: 'actions', label: 'Follow-on Actions', icon: ArrowRight },
    { id: 'handover', label: 'Handover', icon: CheckCircle }
  ];

  const renderTabContent = () => {
    switch (activeTab) {
      case 'dashboard':
        return <ProjectClosureDashboard projectId={projectId} />;

      case 'closure':
        return (
          <div className="space-y-6">
            {closure ? (
              <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-6">
                <div className="flex items-start justify-between mb-6">
                  <div>
                    <h3 className="text-xl font-bold text-gray-900 dark:text-white mb-2">
                      Project Closure
                    </h3>
                    <div className="flex items-center gap-4 text-sm">
                      <span className="px-3 py-1 rounded-full bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300 capitalize">
                        {closure.closure_type.replace('-', ' ')}
                      </span>
                      <span className="px-3 py-1 rounded-full bg-purple-100 text-purple-800 dark:bg-purple-900/30 dark:text-purple-300 capitalize">
                        {closure.closure_status.replace('-', ' ')}
                      </span>
                      <span className="px-3 py-1 rounded-full bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300 capitalize">
                        {closure.closure_phase.replace('-', ' ')}
                      </span>
                    </div>
                  </div>
                  <RowActionButton variant="edit" label="Edit closure" onClick={openClosureForm} />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div>
                    <h4 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">
                      Closure Reason
                    </h4>
                    <p className="text-sm text-gray-600 dark:text-gray-400">
                      {closure.closure_reason}
                    </p>
                  </div>
                  <div>
                    <h4 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">
                      Checklist Completion
                    </h4>
                    <div className="flex items-center gap-3">
                      <div className="flex-1 bg-gray-200 dark:bg-gray-700 rounded-full h-2">
                        <div
                          className="bg-green-600 dark:bg-green-400 h-2 rounded-full"
                          style={{ width: `${closure.checklist_completion_percentage}%` }}
                        ></div>
                      </div>
                      <span className="text-sm font-semibold text-gray-700 dark:text-gray-300">
                        {closure.checklist_completion_percentage}%
                      </span>
                    </div>
                  </div>
                </div>

                {closure.performance_summary && (
                  <div className="mt-6">
                    <h4 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">
                      Performance Summary
                    </h4>
                    <p className="text-sm text-gray-600 dark:text-gray-400">
                      {closure.performance_summary}
                    </p>
                  </div>
                )}
              </div>
            ) : (
              <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-12 text-center">
                <FileX className="h-16 w-16 text-gray-400 dark:text-gray-400 mx-auto mb-4" />
                <h3 className="text-xl font-semibold text-gray-900 dark:text-white mb-2">
                  No Closure Initiated
                </h3>
                <p className="text-gray-600 dark:text-gray-400 mb-6">
                  Start the project closure process to formally close this project
                </p>
                <button
                  onClick={openClosureForm}
                  className="px-6 py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium inline-flex items-center gap-2"
                >
                  <Plus className="h-5 w-5" />
                  Initiate Closure
                </button>
              </div>
            )}
          </div>
        );

      case 'end-report':
        return (
          <div className="space-y-6">
            {endReport ? (
              <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-6">
                <div className="flex items-start justify-between mb-6">
                  <div>
                    <h3 className="text-xl font-bold text-gray-900 dark:text-white mb-2">
                      {endReport.report_title || 'End Project Report'}
                    </h3>
                    <div className="flex items-center gap-4 text-sm">
                      {endReport.report_date && (
                        <span className="text-gray-600 dark:text-gray-400">
                          {new Date(endReport.report_date).toLocaleDateString()}
                        </span>
                      )}
                      {endReport.document_ref && (
                        <span className="text-gray-600 dark:text-gray-400">
                          {endReport.document_ref}
                        </span>
                      )}
                      <span className={`px-3 py-1 rounded-full capitalize ${
                        endReport.approval_status === 'approved' || endReport.approval_status === 'final'
                          ? 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300'
                          : endReport.approval_status === 'rejected'
                          ? 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300'
                          : 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-300'
                      }`}>
                        {endReport.approval_status || 'draft'}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => navigate(platformProjectPath(routeKey, 'closure', 'end-project-report', endReport.document_ref || endReport.id))}
                      className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium"
                    >
                      View Full Report
                    </button>
                    {(endReport.approval_status === 'draft' || endReport.approval_status === 'rejected') && (
                      <RowActionButton
                        variant="edit"
                        label="Edit end project report"
                        onClick={() => navigate(platformProjectPath(routeKey, 'closure', 'end-project-report', endReport.document_ref || endReport.id, 'edit'))}
                      />
                    )}
                  </div>
                </div>

                <div className="space-y-4">
                  {endReport.executive_summary && (
                    <div>
                      <h4 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">
                        Executive Summary
                      </h4>
                      <p className="text-sm text-gray-600 dark:text-gray-400 line-clamp-3">
                        {endReport.executive_summary}
                      </p>
                    </div>
                  )}
                  {endReport.project_managers_report && (
                    <div>
                      <h4 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">
                        Project Manager's Report
                      </h4>
                      <p className="text-sm text-gray-600 dark:text-gray-400 line-clamp-3">
                        {endReport.project_managers_report}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-12 text-center">
                <FileText className="h-16 w-16 text-gray-400 dark:text-gray-400 mx-auto mb-4" />
                <h3 className="text-xl font-semibold text-gray-900 dark:text-white mb-2">
                  No End Project Report
                </h3>
                <p className="text-gray-600 dark:text-gray-400 mb-6">
                  Create a comprehensive end project report
                </p>
                <button
                  onClick={() => navigate(platformProjectPath(routeKey, 'closure', 'end-project-report', 'create'))}
                  className="px-6 py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium inline-flex items-center gap-2"
                >
                  <Plus className="h-5 w-5" />
                  Create Report
                </button>
              </div>
            )}
          </div>
        );

      case 'lessons':
        return (
          <LessonsLearnedList
            lessons={lessons}
            onEdit={handleEditLesson}
            onRefresh={loadClosingData}
            onAdd={() => {
              setEditingLesson(null);
              setShowLessonForm(true);
            }}
          />
        );

      case 'actions':
        return (
          <FollowOnActionsList
            actions={actions}
            onView={(action) => openAction(action, 'view')}
            onEdit={(action) => openAction(action, 'edit')}
            onRefresh={loadClosingData}
            onAdd={() => openAction(null)}
          />
        );

      case 'handover':
        return (
          <div className="space-y-6">
            {handover ? (
              <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-6">
                <div className="flex items-start justify-between mb-6">
                  <div>
                    <h3 className="text-xl font-bold text-gray-900 dark:text-white mb-2">
                      Project Handover
                    </h3>
                    <div className="flex items-center gap-4 text-sm">
                      <span className="px-3 py-1 rounded-full bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300 capitalize">
                        {handover.handover_type}
                      </span>
                      <span className={`px-3 py-1 rounded-full capitalize ${
                        handover.handover_status === 'completed'
                          ? 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300'
                          : 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-300'
                      }`}>
                        {handover.handover_status.replace('-', ' ')}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <RowActionButton variant="view" label="View handover" onClick={() => openHandover('view')} />
                    <RowActionButton variant="edit" label="Edit handover" onClick={() => openHandover('edit')} />
                    <RowActionButton variant="delete" label="Delete handover" onClick={handleDeleteHandover} disabled={deletingHandover} />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-6">
                  <div className="flex items-center gap-3">
                    <CheckCircle className={`h-5 w-5 ${
                      handover.documentation_complete
                        ? 'text-green-600 dark:text-green-400'
                        : 'text-gray-400 dark:text-gray-400'
                    }`} />
                    <span className="text-sm text-gray-700 dark:text-gray-300">
                      Documentation
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <CheckCircle className={`h-5 w-5 ${
                      handover.training_complete
                        ? 'text-green-600 dark:text-green-400'
                        : 'text-gray-400 dark:text-gray-400'
                    }`} />
                    <span className="text-sm text-gray-700 dark:text-gray-300">
                      Training
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <CheckCircle className={`h-5 w-5 ${
                      handover.knowledge_transfer_complete
                        ? 'text-green-600 dark:text-green-400'
                        : 'text-gray-400 dark:text-gray-400'
                    }`} />
                    <span className="text-sm text-gray-700 dark:text-gray-300">
                      Knowledge Transfer
                    </span>
                  </div>
                </div>

                {handover.support_arrangements && (
                  <div>
                    <h4 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">
                      Support Arrangements
                    </h4>
                    <ul className="list-disc pl-5 text-sm text-gray-700 dark:text-gray-200 space-y-1">
                      {String(handover.support_arrangements).split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line, index) => (
                        <li key={`${index}-${line}`}>{line}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ) : (
              <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-12 text-center">
                <CheckCircle className="h-16 w-16 text-gray-400 dark:text-gray-400 mx-auto mb-4" />
                <h3 className="text-xl font-semibold text-gray-900 dark:text-white mb-2">
                  No Handover Documented
                </h3>
                <p className="text-gray-600 dark:text-gray-400 mb-6">
                  Create a handover checklist to transition to operations
                </p>
                <button
                  onClick={() => openHandover('edit')}
                  className="px-6 py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium inline-flex items-center gap-2"
                >
                  <Plus className="h-5 w-5" />
                  Create Handover
                </button>
              </div>
            )}
          </div>
        );

      default:
        return null;
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900">
      {/* Header */}
      <div className="bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700">
        <div className="w-full px-3 sm:px-4 lg:px-5 xl:px-6 py-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <button
                onClick={handleBack}
                className="p-2 text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg" aria-label="Back">
                <ArrowLeft className="h-5 w-5" />
              </button>
              <div>
                <h1 className="text-2xl font-bold text-gray-900 dark:text-white">
                  Closing Project
                </h1>
                {project && (
                  <p className="text-sm text-gray-600 dark:text-gray-400 mt-1">
                    {project.project_name} ({project.project_code})
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Tab Navigation */}
      <div className="bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700">
        <div className="w-full px-3 sm:px-4 lg:px-5 xl:px-6">
          <nav className="flex space-x-8 overflow-x-auto">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex items-center gap-2 px-1 py-4 text-sm font-medium border-b-2 whitespace-nowrap transition-colors ${
                    activeTab === tab.id
                      ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                      : 'border-transparent text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200 hover:border-gray-300 dark:hover:border-gray-600'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {tab.label}
                </button>
              );
            })}
          </nav>
        </div>
      </div>

      {/* Tab Content */}
      <div className="w-full px-3 sm:px-4 lg:px-5 xl:px-6 py-8">
        {renderTabContent()}
      </div>

      {/* Modals */}
      {showEndReportForm && (
        <EndProjectReportForm
          projectId={projectId}
          report={endReport}
          onClose={() => setShowEndReportForm(false)}
          onSuccess={handleEndReportSuccess}
        />
      )}

      {showLessonForm && (
        <LessonsLearnedForm
          projectId={projectId}
          lesson={editingLesson}
          onClose={() => {
            setShowLessonForm(false);
            setEditingLesson(null);
          }}
          onSuccess={handleLessonSuccess}
        />
      )}

    </div>
  );
}
