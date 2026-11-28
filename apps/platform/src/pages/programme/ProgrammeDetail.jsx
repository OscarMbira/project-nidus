import { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { useEntityId } from '../../lib/useEntityId';
import { ArrowLeft, Target, TrendingUp, AlertTriangle, Activity, Calendar, CheckCircle, Link2, Layers } from 'lucide-react';
import {
  getProgramme,
  deleteProgramme,
  getProgrammeProjects,
  getProgrammeDependencies,
  getProgrammeBenefits,
  getProgrammeMilestones,
  getProgrammeReports,
} from '../../services/programmeService';
import ProgrammeDashboard from '../../components/programme/ProgrammeDashboard';
import DependencyMapVisualization from '../../components/programme/DependencyMapVisualization';
import BenefitsRealizationChart from '../../components/programme/BenefitsRealizationChart';
import ProgrammeTimelineView from '../../components/programme/ProgrammeTimelineView';
import ProgrammeForm from '../../components/programme/ProgrammeForm';
import ExportRecordButtons from '@nidus/ui/ExportRecordButtons';
import { RowActionButton } from '@nidus/ui';
import DetailAuditTabList from '@nidus/ui/DetailAuditTabList';
import AuditDetailsPanel from '@nidus/ui/AuditDetailsPanel';
import AuditCard from '@nidus/ui/AuditCard';
import AuditField from '@nidus/ui/AuditField';
import AuditTimestampPair from '@nidus/ui/AuditTimestampPair';
import { humanizeAuditToken, resolveAuditUserLabels } from '@nidus/shared/utils/auditDisplayUtils';
import TierFieldCustomisationPanel from '@nidus/ui/TierFieldCustomisationPanel.jsx';
import TierFormPolicyPanel from '../../components/shared-app/TierFormPolicyPanel.jsx';
import ForkIndustryTemplatePanel from '@nidus/ui/templates/ForkIndustryTemplatePanel.jsx';
import ForkLegacyTemplatePanel from '@nidus/ui/templates/ForkLegacyTemplatePanel.jsx';
import { platformDb } from '../../services/supabase/supabaseClient';
import { getCurrentUserAccountId } from '@nidus/shared/utils/accountResolution';
import {
  forkIndustryTemplateForEntity,
  forkLegacyTemplateForEntity,
} from '@nidus/shared/services/industryTemplateTierService.js';
import { duplicateTemplate } from '../../services/industryTemplateService';
import {
  duplicateLegacyDocumentTemplate,
  duplicateStructuredListTemplate,
} from '@nidus/shared/services/legacyTemplateService.js';
import { exportRecordToExcel, exportRecordToWord, exportRecordToPPT, exportRecordToCSV, exportRecordToXML, exportRecordToJSON, exportRecordToPrint } from '@nidus/shared/utils/exportUtils';
import { TableRowNumberHeader, TableRowNumberCell } from '@nidus/ui/Table'
import { getDisplayRowNumber } from '@nidus/shared/utils/tableRowNumberUtils'

const PROGRAMME_VIEW_SECTIONS = [
  { title: 'Programme', fields: [
    { key: 'programme_name', label: 'Name' },
    { key: 'programme_code', label: 'Code' },
    { key: 'programme_status', label: 'Status' },
    { key: 'programme_description', label: 'Description' }
  ]}
];

function ProgrammeProjectsTab({ programmeId }) {
  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    const load = async () => {
      try {
        setLoading(true);
        setError(null);
        const data = await getProgrammeProjects(programmeId);
        setProjects(data || []);
      } catch (err) {
        console.error('Error loading programme projects:', err);
        setError(err.message || 'Failed to load projects');
      } finally {
        setLoading(false);
      }
    };
    if (programmeId) load();
  }, [programmeId]);

  if (loading) {
    return (
      <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-6 text-center">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600 mx-auto mb-3" />
        <p className="text-gray-500 dark:text-gray-400 text-sm">Loading programme projects...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-4">
        <p className="text-sm text-red-800 dark:text-red-200">Error loading projects: {error}</p>
      </div>
    );
  }

  if (!projects.length) {
    return (
      <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-6 text-center">
        <p className="text-gray-500 dark:text-gray-400">No projects have been assigned to this programme yet.</p>
      </div>
    );
  }

  return (
    <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-6 overflow-x-auto">
      <table className="min-w-full text-sm">
        <thead>
          <tr className="text-left text-gray-500 dark:text-gray-400 border-b border-gray-200 dark:border-gray-700">
                <TableRowNumberHeader className="!normal-case" />
            <th className="py-2 pr-4">Project</th>
            <th className="py-2 pr-4">Code</th>
            <th className="py-2 pr-4">Status</th>
            <th className="py-2 pr-4">Programme Priority</th>
          </tr>
        </thead>
        <tbody>
          {projects.map((row, index) => (
            <tr key={row.id} className="border-b border-gray-100 dark:border-gray-700 last:border-0">
                    <TableRowNumberCell number={getDisplayRowNumber(index)} />
              <td className="py-2 pr-4 text-gray-900 dark:text-white">
                {row.project?.project_name || 'Unknown Project'}
              </td>
              <td className="py-2 pr-4 text-gray-700 dark:text-gray-300">
                {row.project?.project_code || ''}
              </td>
              <td className="py-2 pr-4">
                <span className="px-2 py-1 text-xs rounded-full bg-gray-100 dark:bg-gray-800 text-gray-800 dark:text-gray-200">
                  {row.project?.project_status || 'unknown'}
                </span>
              </td>
              <td className="py-2 pr-4 text-gray-700 dark:text-gray-300 capitalize">
                {row.programme_priority || 'normal'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ProgrammeDependenciesTab({ programmeId }) {
  const [dependencies, setDependencies] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    const load = async () => {
      try {
        setLoading(true);
        setError(null);
        const data = await getProgrammeDependencies(programmeId);
        setDependencies(data || []);
      } catch (err) {
        console.error('Error loading programme dependencies:', err);
        setError(err.message || 'Failed to load dependencies');
      } finally {
        setLoading(false);
      }
    };
    if (programmeId) load();
  }, [programmeId]);

  if (loading) {
    return (
      <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-6 text-center">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600 mx-auto mb-3" />
        <p className="text-gray-500 dark:text-gray-400 text-sm">Loading dependencies...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-4">
        <p className="text-sm text-red-800 dark:text-red-200">Error loading dependencies: {error}</p>
      </div>
    );
  }

  return (
    <DependencyMapVisualization dependencies={dependencies} />
  );
}

function ProgrammeBenefitsTab({ programmeId }) {
  const [benefits, setBenefits] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    const load = async () => {
      try {
        setLoading(true);
        setError(null);
        const data = await getProgrammeBenefits(programmeId);
        setBenefits(data || []);
      } catch (err) {
        console.error('Error loading programme benefits:', err);
        setError(err.message || 'Failed to load benefits');
      } finally {
        setLoading(false);
      }
    };
    if (programmeId) load();
  }, [programmeId]);

  if (loading) {
    return (
      <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-6 text-center">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600 mx-auto mb-3" />
        <p className="text-gray-500 dark:text-gray-400 text-sm">Loading benefits...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-4">
        <p className="text-sm text-red-800 dark:text-red-200">Error loading benefits: {error}</p>
      </div>
    );
  }

  return <BenefitsRealizationChart benefits={benefits} />;
}

function ProgrammeTimelineTab({ programmeId, programme }) {
  const [milestones, setMilestones] = useState([]);
  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    const load = async () => {
      try {
        setLoading(true);
        setError(null);
        const [ms, proj] = await Promise.all([
          getProgrammeMilestones(programmeId),
          getProgrammeProjects(programmeId),
        ]);
        setMilestones(ms || []);
        setProjects(proj || []);
      } catch (err) {
        console.error('Error loading programme timeline:', err);
        setError(err.message || 'Failed to load timeline');
      } finally {
        setLoading(false);
      }
    };
    if (programmeId) load();
  }, [programmeId]);

  if (loading) {
    return (
      <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-6 text-center">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600 mx-auto mb-3" />
        <p className="text-gray-500 dark:text-gray-400 text-sm">Loading timeline...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-4">
        <p className="text-sm text-red-800 dark:text-red-200">Error loading timeline: {error}</p>
      </div>
    );
  }

  return (
    <ProgrammeTimelineView
      programme={programme}
      milestones={milestones}
      projects={projects}
    />
  );
}

function ProgrammeReportsTab({ programmeId }) {
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    const load = async () => {
      try {
        setLoading(true);
        setError(null);
        const data = await getProgrammeReports(programmeId);
        setReports(data || []);
      } catch (err) {
        console.error('Error loading programme reports:', err);
        setError(err.message || 'Failed to load reports');
      } finally {
        setLoading(false);
      }
    };
    if (programmeId) load();
  }, [programmeId]);

  if (loading) {
    return (
      <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-6 text-center">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600 mx-auto mb-3" />
        <p className="text-gray-500 dark:text-gray-400 text-sm">Loading reports...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-4">
        <p className="text-sm text-red-800 dark:text-red-200">Error loading reports: {error}</p>
      </div>
    );
  }

  if (!reports.length) {
    return (
      <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-6 text-center">
        <p className="text-gray-500 dark:text-gray-400">No reports found for this programme.</p>
      </div>
    );
  }

  return (
    <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-6 overflow-x-auto">
      <table className="min-w-full text-sm">
        <thead>
          <tr className="text-left text-gray-500 dark:text-gray-400 border-b border-gray-200 dark:border-gray-700">
                <TableRowNumberHeader className="!normal-case" />
            <th className="py-2 pr-4">Date</th>
            <th className="py-2 pr-4">Type</th>
            <th className="py-2 pr-4">Status</th>
            <th className="py-2 pr-4">Generated By</th>
            <th className="py-2 pr-4">Approved By</th>
          </tr>
        </thead>
        <tbody>
          {reports.map((r, index) => (
            <tr key={r.id} className="border-b border-gray-100 dark:border-gray-700 last:border-0">
                    <TableRowNumberCell number={getDisplayRowNumber(index)} />
              <td className="py-2 pr-4 text-gray-700 dark:text-gray-300">
                {r.report_date || '—'}
              </td>
              <td className="py-2 pr-4 text-gray-900 dark:text-white capitalize">
                {r.report_type || '—'}
              </td>
              <td className="py-2 pr-4 text-gray-700 dark:text-gray-300 capitalize">
                {r.report_status || '—'}
              </td>
              <td className="py-2 pr-4 text-gray-700 dark:text-gray-300">
                {r.generated_by?.full_name || r.generated_by?.email || '—'}
              </td>
              <td className="py-2 pr-4 text-gray-700 dark:text-gray-300">
                {r.approved_by?.full_name || r.approved_by?.email || '—'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function ProgrammeDetail() {
  const { id } = useParams();
  const { uuid: programmeUuid, loading: idResolving, error: idResolveError } = useEntityId(id || '', 'programme');
  const navigate = useNavigate();
  const location = useLocation();
  const isPlatformContext = location.pathname.startsWith('/platform');
  const basePath = isPlatformContext ? '/platform/programme' : '/programme';
  const [programme, setProgramme] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [activeTab, setActiveTab] = useState('dashboard');
  const [showForm, setShowForm] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [accountId, setAccountId] = useState(null);
  const [auditUserLabels, setAuditUserLabels] = useState({});

  useEffect(() => {
    if (activeTab !== 'audit' || !programme) return;
    let cancelled = false;
    (async () => {
      const labels = await resolveAuditUserLabels(platformDb, [programme.created_by, programme.updated_by]);
      if (!cancelled) setAuditUserLabels(labels || {});
    })();
    return () => { cancelled = true; };
  }, [activeTab, programme]);

  useEffect(() => {
    getCurrentUserAccountId().then(setAccountId);
  }, []);

  const fetchProgramme = useCallback(async () => {
    if (!programmeUuid) return;
    try {
      setLoading(true);
      setError(null);
      const data = await getProgramme(programmeUuid);
      setProgramme(data);
    } catch (err) {
      console.error('Error fetching programme:', err);
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [programmeUuid]);

  useEffect(() => {
    if (!id) return;
    if (idResolving) return;
    if (!programmeUuid || idResolveError === 'not_found') {
      setLoading(false);
      if (idResolveError === 'not_found') setError('Programme not found');
      return;
    }
    fetchProgramme();
  }, [id, programmeUuid, idResolving, idResolveError, fetchProgramme]);

  const handleDelete = async () => {
    try {
      if (!programmeUuid) return;
      await deleteProgramme(programmeUuid);
      navigate(basePath, { replace: true, state: { toast: { type: 'success', message: `Programme "${programme?.programme_name}" (${programme?.programme_code || programmeUuid}) deleted successfully.` } } });
    } catch (error) {
      console.error('Error deleting programme:', error);
      alert('Error deleting programme: ' + error.message);
    }
  };

  const handleProgrammeSaved = () => {
    setShowForm(false);
    fetchProgramme();
  };

  if (loading || idResolving) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="flex items-center justify-center h-64">
          <div className="text-center">
            <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto" />
            <p className="mt-2 text-sm text-gray-600 dark:text-gray-400">Loading programme...</p>
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-4">
          <div className="flex items-center gap-2 text-red-800 dark:text-red-300">
            <AlertTriangle className="h-5 w-5" />
            <span className="font-medium">Error loading programme: {error}</span>
          </div>
          <button
            onClick={() => navigate(basePath)}
            className="mt-4 px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg text-sm font-medium"
          >
            Back to Programmes
          </button>
        </div>
      </div>
    );
  }

  if (!programme) {
    return null;
  }

  const tabs = [
    { id: 'dashboard', label: 'Dashboard', icon: Activity },
    { id: 'projects', label: 'Projects', icon: Target },
    { id: 'dependencies', label: 'Dependencies', icon: Link2 },
    { id: 'benefits', label: 'Benefits', icon: CheckCircle },
    { id: 'timeline', label: 'Timeline', icon: Calendar },
    { id: 'reports', label: 'Reports', icon: TrendingUp },
    { id: 'templates', label: 'Field Templates', icon: Layers },
  ];

  const VIEW_TABS = [...tabs.map((t) => ({ value: t.id, label: t.label })), { value: 'audit', label: 'Audit details' }];

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      {/* Header */}
      <div className="mb-6">
        <div className="flex items-center gap-4 mb-4">
          <button aria-label="Back"
            onClick={() => navigate(-1)}
            className="p-2 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition-colors"
          >
            <ArrowLeft className="h-5 w-5 text-gray-600 dark:text-gray-400" />
          </button>
          <div className="flex-1">
            <div className="flex items-center gap-3">
              <Target className="h-8 w-8 text-blue-600 dark:text-blue-400" />
              <div>
                <h1 className="text-3xl font-bold text-gray-900 dark:text-white">
                  {programme.programme_name}
                </h1>
                {programme.programme_code && (
                  <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                    {programme.programme_code}
                  </p>
                )}
              </div>
            </div>
            {programme.programme_description && (
              <p className="text-gray-600 dark:text-gray-400 mt-2 max-w-3xl">
                {programme.programme_description}
              </p>
            )}
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <ExportRecordButtons
              onExportPPT={() => exportRecordToPPT(PROGRAMME_VIEW_SECTIONS, programme, `Programme_${programme.programme_code || programmeUuid}`)}
              onExportWord={() => exportRecordToWord(PROGRAMME_VIEW_SECTIONS, programme, `Programme_${programme.programme_code || programmeUuid}`)}
              onExportExcel={() => exportRecordToExcel(PROGRAMME_VIEW_SECTIONS, programme, `Programme_${programme.programme_code || programmeUuid}`)}
              onExportCSV={() => exportRecordToCSV(PROGRAMME_VIEW_SECTIONS, programme, `Programme_${programme.programme_code || programmeUuid}`)}
              onExportXML={() => exportRecordToXML(PROGRAMME_VIEW_SECTIONS, programme, `Programme_${programme.programme_code || programmeUuid}`)}
              onExportJSON={() => exportRecordToJSON(PROGRAMME_VIEW_SECTIONS, programme, `Programme_${programme.programme_code || programmeUuid}`)}
              onExportPrint={() => exportRecordToPrint(PROGRAMME_VIEW_SECTIONS, programme, `Programme_${programme.programme_code || programmeUuid}`)}
            />
            <RowActionButton variant="edit" label="Edit programme" onClick={() => setShowForm(true)} />
            <button
              type="button"
              onClick={() => navigate(`/platform/programme/${programmeUuid}/members`)}
              className="px-3 py-1.5 text-sm border border-gray-300 dark:border-gray-600 rounded-lg text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700"
            >
              Members
            </button>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="border-b border-gray-200 dark:border-gray-700 mb-6">
        <DetailAuditTabList tabs={VIEW_TABS} activeTab={activeTab} onChange={setActiveTab} />
      </div>

      {/* Tab Content */}
      <div>
        {activeTab === 'dashboard' && (
          <ProgrammeDashboard programmeId={programmeUuid} />
        )}

        {activeTab === 'projects' && (
          <ProgrammeProjectsTab programmeId={programmeUuid} />
        )}

        {activeTab === 'dependencies' && (
          <ProgrammeDependenciesTab programmeId={programmeUuid} />
        )}

        {activeTab === 'benefits' && (
          <ProgrammeBenefitsTab programmeId={programmeUuid} />
        )}

        {activeTab === 'timeline' && (
          <ProgrammeTimelineTab programmeId={programmeUuid} programme={programme} />
        )}

        {activeTab === 'reports' && (
          <ProgrammeReportsTab programmeId={programmeUuid} />
        )}

        {activeTab === 'templates' && (
          <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-6 space-y-8">
            <div>
              <h2 className="text-xl font-semibold text-gray-900 dark:text-white mb-1">
                Field Templates
              </h2>
              <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">
                Fields inherited from the portfolio or PMO default, with the option to override or add fields local to this programme.
              </p>
              {accountId ? (
                <TierFieldCustomisationPanel
                  db={platformDb}
                  accountId={accountId}
                  tier="programme"
                  entityType="programme"
                  entityId={programmeUuid}
                  entityName={programme?.programme_name}
                />
              ) : (
                <p className="text-sm text-gray-500 dark:text-gray-400">Loading…</p>
              )}
            </div>
            <div>
              <h2 className="text-xl font-semibold text-gray-900 dark:text-white mb-1">
                Form Templates
              </h2>
              <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">
                Enable/disable and require fields on shared forms, or add fields local to this programme.
              </p>
              {accountId && (
                <TierFormPolicyPanel
                  mode="platform"
                  accountId={accountId}
                  tier="programme"
                  entityType="programme"
                  entityId={programmeUuid}
                  entityName={programme?.programme_name}
                />
              )}
            </div>
            {accountId ? (
              <>
                <ForkIndustryTemplatePanel
                  entityLabel="programme"
                  forkIndustryTemplate={() =>
                    forkIndustryTemplateForEntity(platformDb, {
                      accountId,
                      entityType: 'programme',
                      entityId: programmeUuid,
                      tier: 'programme',
                      entityName: programme?.programme_name,
                      duplicateTemplateFn: duplicateTemplate,
                      catalogDb: platformDb,
                    })
                  }
                />
                <ForkLegacyTemplatePanel
                  entityLabel="programme"
                  domain="legacy_document"
                  forkLegacyTemplate={() =>
                    forkLegacyTemplateForEntity(platformDb, {
                      accountId,
                      entityType: 'programme',
                      entityId: programmeUuid,
                      tier: 'programme',
                      domain: 'legacy_document',
                      entityName: programme?.programme_name,
                      duplicateFn: (id) => duplicateLegacyDocumentTemplate(platformDb, id, { accountId }),
                      catalogDb: platformDb,
                    })
                  }
                />
                <ForkLegacyTemplatePanel
                  entityLabel="programme"
                  domain="structured_list"
                  forkLegacyTemplate={() =>
                    forkLegacyTemplateForEntity(platformDb, {
                      accountId,
                      entityType: 'programme',
                      entityId: programmeUuid,
                      tier: 'programme',
                      domain: 'structured_list',
                      entityName: programme?.programme_name,
                      duplicateFn: (id) => duplicateStructuredListTemplate(platformDb, id, { accountId }),
                      catalogDb: platformDb,
                    })
                  }
                />
              </>
            ) : null}
          </div>
        )}

        {activeTab === 'audit' && (
          <AuditDetailsPanel description="Who created or changed this programme, and how it is classified.">
            <AuditCard title="Identity" description="How this programme is labelled and tracked.">
              <AuditField label="Code" value={programme.programme_code} />
              <AuditField label="Name" value={programme.programme_name} />
              <AuditField label="Status" value={humanizeAuditToken(programme.programme_status)} />
            </AuditCard>
            <AuditCard title="Classification" description="Where this programme sits.">
              <AuditField label="Owner" value={programme.programme_owner?.full_name || programme.programme_owner?.email} />
              <AuditField label="Manager" value={programme.programme_manager?.full_name || programme.programme_manager?.email} />
            </AuditCard>
            <AuditCard title="Record history" description="When this programme was created and last changed.">
              <AuditField label="Created by" value={programme.created_by ? auditUserLabels[programme.created_by] || null : null} />
              <AuditTimestampPair dateLabel="Created at" value={programme.created_at} />
              <AuditField label="Updated by" value={programme.updated_by ? auditUserLabels[programme.updated_by] || null : null} />
              <AuditTimestampPair dateLabel="Last updated" value={programme.updated_at} />
            </AuditCard>
          </AuditDetailsPanel>
        )}
      </div>

      {/* Edit Form Modal */}
      {showForm && (
        <ProgrammeForm
          programme={programme}
          onSave={handleProgrammeSaved}
          onCancel={() => setShowForm(false)}
        />
      )}
    </div>
  );
}

