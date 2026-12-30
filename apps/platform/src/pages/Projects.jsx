/**
 * Projects Page
 * Optimised: single-query My Projects, no refetch on My-tab search, abort in-flight loads,
 * faster session bootstrap (getSession), memoised grid/list rows.
 */

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { FolderKanban, Plus, Search } from 'lucide-react';
import { platformDb } from '@nidus/supabase';
import { getCurrentUserAccountId } from '@nidus/shared/utils/accountResolution';
import { userHasAnyRole } from '@nidus/shared/utils/menuLayoutUtils';
import { getMyProjects, getAllProjects, deleteProject } from '../services/projectService';
import { platformProjectPath } from '@nidus/shared/utils/projectRouteParam';
import { PMO_SUITE_ADMIN_ROLE_NAMES } from '../services/pmoSuiteRoleAccess';
import PageHelpLink from '@nidus/ui/PageHelpLink';

/** Roles that should see organisation-wide projects by default (not PM-assigned only). */
const ORG_WIDE_PROJECT_VIEWER_ROLES = [
  ...PMO_SUITE_ADMIN_ROLE_NAMES,
  'account_owner',
  'portfolio_manager',
];
import ExportListMenu from '@nidus/ui/ExportListMenu';
import { fetchBatchExportForEntities } from '../features/local-data-extensions/api/customFieldValuesApi';
import { TableHeaderCell, TableRowNumberHeader, TableRowNumberCell } from '@nidus/ui/Table';
import { getDisplayRowNumber } from '@nidus/shared/utils/tableRowNumberUtils';
import { ProjectGridCard, ProjectListRow, getProjectMethodologyLabel } from '../components/project/ProjectsListViews';
import { useSortableTable } from '@nidus/shared/hooks/useSortableTable';
import { useViewMode } from '@nidus/shared/hooks/useViewMode';
import ViewToggle from '@nidus/ui/ViewToggle';
import { useEarlyWarningLevels } from '@nidus/shared/hooks/useEarlyWarningLevels';
import RecordLifecycleListHeader from '@nidus/ui/RecordLifecycleListHeader';
import useRecordLifecycleFilter from '../lib/useRecordLifecycleFilter';

const PROJECT_COLUMNS = [
  { key: 'project_name', label: 'Project Name' },
  { key: 'project_code', label: 'Code' },
  { key: 'project_description', label: 'Description' },
  { key: 'status_name', label: 'Status' },
  { key: 'methodology_label', label: 'Methodology' },
  { key: 'planned_start_date', label: 'Planned Start' },
  { key: 'planned_end_date', label: 'Planned End' },
  { key: 'percentage_complete', label: '% Complete' }
];

function ProjectListSkeleton({ viewMode }) {
  if (viewMode === 'grid') {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 animate-pulse">
        {[1, 2, 3, 4, 5, 6].map((k) => (
          <div key={k} className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-6 h-48" />
        ))}
      </div>
    );
  }
  return (
    <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 overflow-hidden animate-pulse">
      <div className="h-10 bg-gray-100 dark:bg-gray-700/50 flex">
        <div className="flex-1" />
        <div className="w-28 shrink-0" />
      </div>
      {[1, 2, 3, 4, 5].map((k) => (
        <div key={k} className="h-14 border-t border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800/80 flex">
          <div className="flex-1" />
          <div className="w-28 shrink-0 bg-gray-100 dark:bg-gray-700/30" />
        </div>
      ))}
    </div>
  );
}

export default function Projects() {
  const navigate = useNavigate();
  const location = useLocation();
  const isAllProjectsRoute = /\/projects\/all\/?$/.test(location.pathname);
  const [projects, setProjects] = useState([]);
  const [resolvingSession, setResolvingSession] = useState(true);
  const [listLoading, setListLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearchTerm, setDebouncedSearchTerm] = useState('');
  const [organizationId, setOrganizationId] = useState(null);
  const [userId, setUserId] = useState(null);
  /** PMO / org admins — default to org-wide list so Live counts match the table. */
  const [orgWideViewer, setOrgWideViewer] = useState(false);
  const orgWideDefaultAppliedRef = useRef(false);
  // Menu link /platform/projects/all opens the org-wide list for PMO/PM.
  const [activeView, setActiveView] = useState(isAllProjectsRoute ? 'all' : 'my'); // 'my' or 'all'
  const [viewMode, setViewMode] = useViewMode('platform-projects', 'grid');
  const loadGenRef = useRef(0);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [deletingId, setDeletingId] = useState(null);
  const [cfExportCols, setCfExportCols] = useState([]);
  const [cfMatrix, setCfMatrix] = useState({});

  const {
    handleSort,
    getSortDirectionForColumn,
    sortedData,
    supabaseOrder,
  } = useSortableTable({
    defaultSort: { column: 'created_at', direction: 'desc' },
    storageKey: 'nidus-platform-projects-table-sort',
    serverColumnMap: {
      project_name: 'project_name',
      project_code: 'project_code',
      status: 'status_id',
      progress: 'percentage_complete',
      planned_start: 'planned_start_date',
      planned_end: 'planned_end_date',
      created_at: 'created_at',
    },
  });

  const { statusFilter, setStatusFilter, counts } = useRecordLifecycleFilter('projects');

  const projectSortAccessors = useMemo(
    () => ({
      project_name: (r) => r.project_name ?? '',
      project_code: (r) => r.project_code ?? '',
      status: (r) => r.project_statuses?.status_name ?? '',
      progress: (r) => r.percentage_complete ?? -1,
      planned_start: (r) => r.planned_start_date ?? '',
      planned_end: (r) => r.planned_end_date ?? '',
      created_at: (r) => r.created_at ?? '',
    }),
    []
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearchTerm(searchTerm);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  // Keep All tab when URL is /projects/all. Do not force My for org-wide roles on /projects
  // (that was wiping the list while Live still showed org counts).
  useEffect(() => {
    if (isAllProjectsRoute) {
      setActiveView('all');
      return;
    }
    if (!orgWideViewer) {
      setActiveView('my');
    }
  }, [isAllProjectsRoute, orgWideViewer]);

  // First time we learn the user is PMO/org admin on /projects, open All Projects
  // (replace URL so sidebar "All Projects" and Live counts stay consistent).
  useEffect(() => {
    if (!orgWideViewer || isAllProjectsRoute || orgWideDefaultAppliedRef.current) return;
    orgWideDefaultAppliedRef.current = true;
    setActiveView('all');
    navigate('/platform/projects/all', { replace: true });
  }, [orgWideViewer, isAllProjectsRoute, navigate]);

  const loadUserAndOrganization = useCallback(async () => {
    try {
      const { data: { session } } = await platformDb.auth.getSession();
      const user = session?.user;
      if (!user) {
        navigate('/auth/login');
        return;
      }

      const { data: userRecord } = await platformDb
        .from('users')
        .select('id')
        .eq('auth_user_id', user.id)
        .single();

      if (userRecord) {
        setUserId(userRecord.id);
        const [accountId, isOrgWide] = await Promise.all([
          getCurrentUserAccountId(),
          userHasAnyRole({ id: user.id }, ORG_WIDE_PROJECT_VIEWER_ROLES),
        ]);
        if (accountId) {
          setOrganizationId(accountId);
        }
        setOrgWideViewer(Boolean(isOrgWide));
      }
    } catch (error) {
      console.error('Error loading user and organization:', error);
    } finally {
      setResolvingSession(false);
    }
  }, [navigate]);

  useEffect(() => {
    loadUserAndOrganization();
  }, [loadUserAndOrganization]);

  const goToMyProjects = () => {
    setActiveView('my');
    if (isAllProjectsRoute) {
      navigate('/platform/projects');
    }
  };

  const goToAllProjects = () => {
    setActiveView('all');
    if (!isAllProjectsRoute) {
      navigate('/platform/projects/all');
    }
  };

  /** Only "All projects" refetches when search changes; "My projects" filters client-side */
  const serverSearchKey = activeView === 'all' ? debouncedSearchTerm : '';
  const serverSortKey =
    activeView === 'all' ? `${supabaseOrder.column}:${supabaseOrder.ascending ? '1' : '0'}` : '';

  useEffect(() => {
    if (resolvingSession || !userId) return;

    // Wait for account id without wiping a previously good list (race that caused flaky empties).
    if (activeView === 'all' && !organizationId) {
      setListLoading(true);
      return;
    }

    const ac = new AbortController();
    const gen = ++loadGenRef.current;

    (async () => {
      setListLoading(true);
      try {
        let result;
        if (activeView === 'all') {
          result = await getAllProjects(
            organizationId,
            {
              search: serverSearchKey,
              sortColumn: supabaseOrder.column,
              sortAscending: supabaseOrder.ascending,
            },
            { signal: ac.signal }
          );
        } else {
          result = await getMyProjects(userId, {}, { signal: ac.signal });
        }

        if (ac.signal.aborted || gen !== loadGenRef.current) return;
        if (result.aborted) return;

        if (result.success) {
          setProjects(result.data || []);
        }
      } catch (e) {
        if (!ac.signal.aborted) console.error('Error loading projects:', e);
      } finally {
        if (!ac.signal.aborted && gen === loadGenRef.current) {
          setListLoading(false);
        }
      }
    })();

    return () => ac.abort();
  }, [
    organizationId,
    userId,
    activeView,
    serverSearchKey,
    serverSortKey,
    refreshNonce,
    resolvingSession,
    supabaseOrder.column,
    supabaseOrder.ascending,
  ]);

  /** Client-side filter (My tab: primary; All tab: refines server results, e.g. status name) */
  const filteredProjects = useMemo(() => {
    const statuses = statusFilter?.length ? statusFilter : ['live']
    let list = projects.filter((p) => statuses.includes(p.record_status || 'live'))
    const q = debouncedSearchTerm.trim().toLowerCase();
    if (!q) return list;
    return list.filter((project) => {
      const name = project.project_name?.toLowerCase() ?? '';
      const desc = project.project_description?.toLowerCase() ?? '';
      const code = project.project_code?.toLowerCase() ?? '';
      const status = project.project_statuses?.status_name?.toLowerCase() ?? '';
      return (
        name.includes(q) || desc.includes(q) || code.includes(q) || status.includes(q)
      );
    });
  }, [projects, debouncedSearchTerm, statusFilter]);

  /** "All" tab: server-ordered; "My" tab: client sort */
  const displayProjects = useMemo(() => {
    if (activeView === 'all') return filteredProjects;
    return sortedData(filteredProjects, projectSortAccessors);
  }, [activeView, filteredProjects, sortedData, projectSortAccessors]);

  /** v1365 — early-warning level per visible project, one call (nothing when the module is off). */
  const displayProjectIds = useMemo(() => displayProjects.map((p) => p.id), [displayProjects]);
  const { levels: earlyWarningLevels } = useEarlyWarningLevels(displayProjectIds);

  useEffect(() => {
    if (!organizationId || !displayProjects.length) {
      setCfExportCols([]);
      setCfMatrix({});
      return;
    }
    let cancelled = false;
    const ids = displayProjects.map((p) => p.id).filter(Boolean);
    (async () => {
      const { columns, matrix } = await fetchBatchExportForEntities(platformDb, {
        accountId: organizationId,
        entityType: 'project',
        entityIds: ids,
        screenCode: 'project_detail',
      });
      if (!cancelled) {
        setCfExportCols(columns || []);
        setCfMatrix(matrix || {});
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [organizationId, displayProjects]);

  const exportColumns = useMemo(() => [...PROJECT_COLUMNS, ...cfExportCols], [cfExportCols]);

  const exportRows = useMemo(
    () =>
      displayProjects.map((p) => ({
        ...p,
        status_name: p.project_statuses?.status_name ?? '',
        methodology_label: getProjectMethodologyLabel(p) ?? '',
        ...(cfMatrix[p.id] || {}),
      })),
    [displayProjects, cfMatrix]
  );

  const goToProject = useCallback(
    (project) => {
      const code = project?.project_code != null ? String(project.project_code).trim() : '';
      const id = project?.id != null ? String(project.id).trim() : '';
      const segment = code || id;
      // Guard template-literal "undefined"/"null" and empty keys before navigating.
      if (!segment || segment === 'undefined' || segment === 'null') return;
      navigate(platformProjectPath(segment));
    },
    [navigate]
  );

  const goToEditProject = useCallback(
    (project) => {
      const code = project?.project_code != null ? String(project.project_code).trim() : '';
      const id = project?.id != null ? String(project.id).trim() : '';
      const segment = code || id;
      if (!segment || segment === 'undefined' || segment === 'null') return;
      navigate(platformProjectPath(segment, 'edit'));
    },
    [navigate]
  );

  const handleDeleteProject = useCallback(
    async (project) => {
      const name = project?.project_name || 'this project';
      if (
        !window.confirm(
          `Delete "${name}"? The project will be removed from lists (soft delete). You can contact support if this was a mistake.`
        )
      ) {
        return;
      }
      setDeletingId(project.id);
      try {
        const result = await deleteProject(project.id);
        if (result.success) {
          setRefreshNonce((n) => n + 1);
        } else {
          window.alert(result.error || 'Could not delete the project.');
        }
      } catch (e) {
        console.error(e);
        window.alert('Could not delete the project.');
      } finally {
        setDeletingId(null);
      }
    },
    []
  );

  if (resolvingSession) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-purple-400 mx-auto mb-4" />
          <p className="text-gray-600 dark:text-gray-400">Loading projects...</p>
        </div>
      </div>
    );
  }

  const showListSkeleton = listLoading && projects.length === 0;
  const showUpdatingHint = listLoading && projects.length > 0;

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <PageHelpLink screenKey="platform.projects" />
        <div className="mb-8">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-3">
              <FolderKanban className="h-8 w-8 text-purple-700 dark:text-purple-400" />
              <h1 className="text-3xl font-bold text-gray-900 dark:text-gray-100">Projects</h1>
            </div>
            <button
              type="button"
              onClick={() => navigate('/platform/projects/create')}
              className="flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors"
            >
              <Plus className="h-5 w-5" />
              Create Project
            </button>
          </div>
          <p className="text-gray-600 dark:text-gray-400">Manage and view all your projects</p>
        </div>

        <RecordLifecycleListHeader
          tableName="projects"
          statusFilter={statusFilter}
          onStatusChange={setStatusFilter}
          counts={counts}
        />

        <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <div className="border-b border-gray-200 dark:border-gray-700">
              <nav className="flex space-x-8" aria-label="Project scope">
                <button
                  type="button"
                  onClick={goToMyProjects}
                  className={`py-4 px-1 border-b-2 font-medium text-sm transition-colors ${
                    activeView === 'my'
                      ? 'border-purple-500 text-purple-700 dark:text-purple-400'
                      : 'border-transparent text-gray-500 dark:text-gray-400 hover:text-gray-300'
                  }`}
                >
                  My Projects
                </button>
                <button
                  type="button"
                  onClick={goToAllProjects}
                  className={`py-4 px-1 border-b-2 font-medium text-sm transition-colors ${
                    activeView === 'all'
                      ? 'border-purple-500 text-purple-700 dark:text-purple-400'
                      : 'border-transparent text-gray-500 dark:text-gray-400 hover:text-gray-300'
                  }`}
                >
                  All Projects
                </button>
              </nav>
            </div>
            {showUpdatingHint && (
              <span className="text-xs text-purple-300/90 animate-pulse" aria-live="polite">
                Updating list…
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <ExportListMenu
              columns={exportColumns}
              data={exportRows}
              baseFilename="Projects"
              disabled={displayProjects.length === 0}
            />
            <div className="relative">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-5 w-5 text-gray-600 dark:text-gray-400 pointer-events-none" />
              <input
                type="search"
                placeholder="Search projects..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                autoComplete="off"
                className="pl-10 pr-4 py-2 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg text-gray-900 dark:text-gray-100 placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-purple-500 w-64 max-w-full"
              />
            </div>

            <ViewToggle
              value={viewMode}
              onChange={setViewMode}
              ariaLabel="Project list layout"
              className="!bg-gray-800 !border-gray-700"
            />
          </div>
        </div>

        {showListSkeleton ? (
          <ProjectListSkeleton viewMode={viewMode} />
        ) : displayProjects.length === 0 ? (
          <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-12 text-center">
            <FolderKanban className="h-16 w-16 text-gray-600 mx-auto mb-4" />
            <h3 className="text-xl font-semibold text-gray-700 dark:text-gray-300 mb-2">No Projects Found</h3>
            <p className="text-gray-500 dark:text-gray-400 mb-6">
              {searchTerm ? 'No projects match your search.' : 'Get started by creating your first project.'}
            </p>
            {!searchTerm && (
              <button
                type="button"
                onClick={() => navigate('/platform/projects/create')}
                className="px-6 py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors"
              >
                Create Project
              </button>
            )}
          </div>
        ) : viewMode === 'grid' ? (
          <div
            className={`grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 ${showUpdatingHint ? 'opacity-75 transition-opacity' : ''}`}
          >
            {displayProjects.map((project, index) => (
              <ProjectGridCard
                key={project.id}
                project={project}
                earlyWarningLevel={earlyWarningLevels[project.id]}
                rowNumber={getDisplayRowNumber(index)}
                onSelect={goToProject}
                onEdit={goToEditProject}
                onDelete={handleDeleteProject}
                deletingId={deletingId}
              />
            ))}
          </div>
        ) : (
          <div
            className={`bg-gray-800 rounded-lg border border-gray-700 overflow-hidden ${showUpdatingHint ? 'opacity-75 transition-opacity' : ''}`}
          >
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="bg-gray-100 dark:bg-gray-700/50">
                  <tr>
                    <TableRowNumberHeader className="!text-gray-300 !normal-case !px-6" />
                    <TableHeaderCell
                      sortable
                      sortDirection={getSortDirectionForColumn('project_name')}
                      onSort={() => handleSort('project_name')}
                      className="!text-gray-300 !normal-case"
                    >
                      Project
                    </TableHeaderCell>
                    <TableHeaderCell
                      sortable
                      sortDirection={getSortDirectionForColumn('project_code')}
                      onSort={() => handleSort('project_code')}
                      className="!text-gray-300 !normal-case whitespace-nowrap"
                    >
                      Code
                    </TableHeaderCell>
                    <TableHeaderCell
                      sortable
                      sortDirection={getSortDirectionForColumn('status')}
                      onSort={() => handleSort('status')}
                      className="!text-gray-300 !normal-case"
                    >
                      Status
                    </TableHeaderCell>
                    <TableHeaderCell
                      sortable={false}
                      className="!text-gray-300 !normal-case"
                    >
                      Methodology
                    </TableHeaderCell>
                    <TableHeaderCell
                      sortable
                      sortDirection={getSortDirectionForColumn('progress')}
                      onSort={() => handleSort('progress')}
                      className="!text-gray-300 !normal-case"
                    >
                      Progress
                    </TableHeaderCell>
                    <TableHeaderCell
                      sortable
                      sortDirection={getSortDirectionForColumn('planned_start')}
                      onSort={() => handleSort('planned_start')}
                      className="!text-gray-300 !normal-case"
                    >
                      Start
                    </TableHeaderCell>
                    <TableHeaderCell
                      sortable
                      sortDirection={getSortDirectionForColumn('planned_end')}
                      onSort={() => handleSort('planned_end')}
                      className="!text-gray-300 !normal-case"
                    >
                      End
                    </TableHeaderCell>
                    <TableHeaderCell
                      sortable={false}
                      className="!text-gray-300 !normal-case text-right sticky right-0 bg-gray-100 dark:bg-gray-700/50 z-[1] shadow-[-8px_0_12px_-8px_rgba(0,0,0,0.35)]"
                      scope="col"
                    >
                      Actions
                    </TableHeaderCell>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
                  {displayProjects.map((project, index) => (
                    <ProjectListRow
                      key={project.id}
                      project={project}
                      earlyWarningLevel={earlyWarningLevels[project.id]}
                      rowNumber={getDisplayRowNumber(index)}
                      onSelect={goToProject}
                      onEdit={goToEditProject}
                      onDelete={handleDeleteProject}
                      deletingId={deletingId}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
