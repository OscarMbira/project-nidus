/**
 * v1239 Slice 5 — Nidus Project Planner app (planner.<domain>, D10).
 *   Public: /, /pricing, /login, /signup, /verify, /reset-password
 *   Signed in: /app/* = the shared @nidus/planning routes (schedule + Planning Hub, D17) plus
 *   Home, Projects, Members, Settings, Billing, Upgrade and the invite page. Sections the user's
 *   menu does not grant redirect to /app (routeGuard.js).
 */
import { lazy, Suspense, useMemo } from 'react'
import { BrowserRouter, Routes, Route, Navigate, Outlet, useLocation } from 'react-router-dom'
import { Toaster } from 'react-hot-toast'
import { platformDb } from '@nidus/supabase'
import { AppConfigProvider } from '@nidus/shared/context/AppConfigContext'
import { FieldCaptureProvider } from '@nidus/shared/fieldCapture/FieldCaptureContext.jsx'
import FieldCaptureStatusBadge from '@nidus/ui/fieldCapture/FieldCaptureStatusBadge.jsx'
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import { ThemeProvider, useTheme } from '@nidus/shared/context/ThemeContext'
import { UnsavedChangesProvider } from '@nidus/shared/context/UnsavedChangesContext'
import { PlanningProvider } from '@nidus/planning/context/PlanningContext.jsx'
import PlannerShell from '@nidus/ui/PlannerShell'
import OrganisationLockGate from '@nidus/ui/organisationData/OrganisationLockGate.jsx' // v1358
import { AuthProvider, useAuth } from './lib/auth.jsx'
import { WorkspaceProvider, useWorkspace } from './lib/workspace.jsx'
import { isRouteAllowed, flattenMenu, sectionOf } from './lib/routeGuard.js'
import PlannerProjectBar from './components/PlannerProjectBar.jsx'
import { inviteTokenFromPath, readPendingInvite, rememberPendingInvite } from './lib/pendingInvite.js'
import { readPendingPlan } from './lib/pendingPlan.js'
import LandingPage from './pages/public/LandingPage.jsx'
import { LoginPage, SignupPage, VerifyPage, ResetPasswordPage } from './pages/public/AuthPages.jsx'
import HelpButton from '@nidus/ui/HelpButton'
import HelpCentrePage from '@nidus/ui/HelpCentrePage'
import HelpArticlePage from '@nidus/ui/HelpArticlePage'

const PricingPage = lazy(() => import('./pages/public/PricingPage.jsx'))
const HomePage = lazy(() => import('./pages/app/HomePage.jsx'))
const ProjectsListPage = lazy(() => import('./pages/app/ProjectsPages.jsx').then((m) => ({ default: m.ProjectsListPage })))
const ProjectCreatePage = lazy(() => import('./pages/app/ProjectsPages.jsx').then((m) => ({ default: m.ProjectCreatePage })))
const SettingsPage = lazy(() => import('./pages/app/SettingsPage.jsx'))
// v1369 Offline site & field capture
const OfflineSyncPage = lazy(() => import('@nidus/ui/fieldCapture/OfflineSyncPage.jsx'))
const OfflineProjectPage = lazy(() => import('@nidus/ui/fieldCapture/OfflineProjectPage.jsx'))
const OfflineRecordPage = lazy(() => import('@nidus/ui/fieldCapture/OfflineRecordPage.jsx'))
const OfflineTaskPage = lazy(() => import('@nidus/ui/fieldCapture/OfflineTaskPage.jsx'))
const ClashPage = lazy(() => import('@nidus/ui/fieldCapture/ClashPage.jsx'))
const IntegrationsLayout = lazy(() => import('./pages/app/IntegrationsPages.jsx'))
const IntegrationsOverview = lazy(() => import('./pages/app/IntegrationsPages.jsx').then((m) => ({ default: m.IntegrationsOverview })))
const ApiKeysPanel = lazy(() => import('./pages/app/IntegrationsPages.jsx').then((m) => ({ default: m.ApiKeysPanel })))
const WebhooksPanel = lazy(() => import('./pages/app/IntegrationsPages.jsx').then((m) => ({ default: m.WebhooksPanel })))
const ScimPanel = lazy(() => import('./pages/app/IntegrationsPages.jsx').then((m) => ({ default: m.ScimPanel })))
const SsoPanel = lazy(() => import('./pages/app/IntegrationsPages.jsx').then((m) => ({ default: m.SsoPanel })))
const ApiDocsPanel = lazy(() => import('./pages/app/IntegrationsPages.jsx').then((m) => ({ default: m.ApiDocsPanel })))
// v1375 Tracker sync: connections tab, Jira sign-in return, project page.
const TrackerConnectionsPanel = lazy(() => import('./pages/app/IntegrationsPages.jsx').then((m) => ({ default: m.TrackerConnectionsPanel })))
const TrackerConnectedPage = lazy(() => import('./pages/app/IntegrationsPages.jsx').then((m) => ({ default: m.TrackerConnectedPage })))
const TrackerSyncPage = lazy(() => import('@nidus/ui/trackerSync/TrackerSyncPage.jsx'))
const MembersPage = lazy(() => import('./pages/app/MembersPage.jsx'))
const InviteAcceptPage = lazy(() => import('./pages/app/InviteAcceptPage.jsx'))
const UpgradePage = lazy(() => import('./pages/app/UpgradePage.jsx'))
const BillingPage = lazy(() => import('./pages/app/BillingPage.jsx'))
const ScheduleRoutes = lazy(() => import('@nidus/planning/routes/ScheduleRoutes.jsx'))
const CrossProjectLevellingScreen = lazy(() => import('@nidus/planning/screens/levelling/CrossProjectLevellingScreen.jsx'))
const ClientBillingRoutes = lazy(() => import('@nidus/planning/screens/billing/BillingScreens.jsx').then((m) => ({ default: m.BillingRoutes })))
const PlanningHubRoutes = lazy(() => import('@nidus/planning/routes/PlanningHubRoutes.jsx'))
// v1272 Ask Nidus (D16: schedule, resources and dependencies only)
const AskNidusWorkspace = lazy(() => import('@nidus/ui/ai/AskNidusWorkspace.jsx'))
const AiSettingsPage = lazy(() => import('@nidus/ui/ai/AiSettingsPage.jsx'))
const OrganisationDataExportPage = lazy(() => import('@nidus/ui/organisationData/OrganisationDataExportPage.jsx')) // v1358
const MigrationCentrePage = lazy(() => import('./pages/app/MigrationCentrePage.jsx')) // v1361
const AskNidusWidget = lazy(() => import('@nidus/ui/ai/AskNidusWidget.jsx'))

const Spinner = ({ text = 'Loading…' }) => <div className="p-6 text-sm text-gray-600 dark:text-gray-300">{text}</div>

function RequireAuth() {
  const { user, loading } = useAuth()
  const location = useLocation()
  if (loading) return <Spinner />
  if (!user) {
    const token = inviteTokenFromPath(location.pathname)
    if (token) rememberPendingInvite(token)
    return <Navigate to={token ? '/signup?invited=1' : '/login'} replace state={{ from: `${location.pathname}${location.search}` }} />
  }
  return (
    <WorkspaceProvider>
      <AppLayout />
    </WorkspaceProvider>
  )
}

function AppLayout() {
  const { signOut } = useAuth()
  const { theme, toggleTheme } = useTheme()
  const ws = useWorkspace()
  const { pathname } = useLocation()
  const rows = useMemo(() => flattenMenu(ws.menu), [ws.menu])

  // v1369: the offline pages work from this device's copy, so they open even when the workspace cannot load (no signal).
  const offlinePage = sectionOf(pathname) === 'offline-sync'
  if (offlinePage && (ws.loading || ws.error)) {
    return (
      <Suspense fallback={<Spinner />}>
        <Outlet />
      </Suspense>
    )
  }
  if (ws.loading) return <Spinner text="Opening your workspace…" />
  if (ws.error) {
    return (
      <div className="max-w-lg mx-auto p-8 text-center">
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">{ws.error}</p>
        <button type="button" onClick={ws.reload} className="mt-4 px-4 py-2 rounded-lg bg-blue-600 text-white text-sm">Try again</button>
      </div>
    )
  }
  const pending = readPendingInvite()
  if (pending && !inviteTokenFromPath(pathname)) return <Navigate to={`/app/invite/${pending}`} replace />
  const pendingPlan = !pending && readPendingPlan()
  if (pendingPlan && pathname !== '/app/upgrade') return <Navigate to={`/app/upgrade?plan=${encodeURIComponent(pendingPlan)}`} replace />
  if (!isRouteAllowed(pathname, rows)) return <Navigate to="/app" replace />

  const ctx = ws.context || {}
  return (
    <PlannerShell
      menu={ws.menu}
      workspace={{ name: ctx.account_name, userName: ctx.full_name, email: ctx.email }}
      status={ctx.status}
      upgradePath="/app/upgrade"
      onSignOut={signOut}
      theme={theme}
      onToggleTheme={toggleTheme}
    >
      <Suspense fallback={<Spinner />}>
        <OrganisationLockGate allowPath="/app/settings/data" onSignOut={signOut}>
          <Outlet />
        </OrganisationLockGate>
      </Suspense>
      {pathname !== '/app/ask' && (
        <Suspense fallback={null}>
          <AskNidusWidget workspacePath="/app/ask" settingsPath="/app/settings/ai" />
        </Suspense>
      )}
      <HelpButton />
    </PlannerShell>
  )
}

export function PlannerRoutes() {
  return (
    <Suspense fallback={<Spinner />}>
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/pricing" element={<PricingPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/signup" element={<SignupPage />} />
        <Route path="/verify" element={<VerifyPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/app" element={<RequireAuth />}>
          <Route index element={<HomePage />} />
          <Route path="projects" element={<ProjectsListPage />} />
          <Route path="projects/new" element={<ProjectCreatePage />} />
          <Route path="schedule/tracker-sync" element={<TrackerSyncPage />} />
          <Route path="schedule/*" element={<ScheduleRoutes fallback={<Spinner />} />} />
          <Route path="levelling" element={<CrossProjectLevellingScreen />} />
          <Route path="client-billing/*" element={<ClientBillingRoutes />} />
          <Route path="planning/*" element={<PlanningHubRoutes fallback={<Spinner />} />} />
          <Route path="members" element={<MembersPage />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="settings/ai" element={<AiSettingsPage />} />
          <Route path="settings/data" element={<OrganisationDataExportPage />} />
          <Route path="migration-centre" element={<MigrationCentrePage />} />
          <Route path="migration-centre/:jobId" element={<MigrationCentrePage />} />
          <Route path="settings/integrations" element={<IntegrationsLayout />}>
            <Route index element={<IntegrationsOverview />} />
            <Route path="api-keys" element={<ApiKeysPanel />} />
            <Route path="webhooks" element={<WebhooksPanel />} />
            <Route path="scim" element={<ScimPanel />} />
            <Route path="sso" element={<SsoPanel />} />
            <Route path="api-docs" element={<ApiDocsPanel />} />
            <Route path="tracker-sync" element={<TrackerConnectionsPanel />} />
            <Route path="tracker-sync/connected" element={<TrackerConnectedPage />} />
          </Route>
          <Route path="ask" element={<AskNidusWorkspace settingsPath="/app/settings/ai" />} />
          <Route path="billing" element={<BillingPage />} />
          {/* v1369 Offline site & field capture (module field_capture) */}
          <Route path="offline-sync" element={<OfflineSyncPage />} />
          <Route path="offline-sync/project/:projectRef" element={<OfflineProjectPage />} />
          <Route path="offline-sync/record/new" element={<OfflineRecordPage />} />
          <Route path="offline-sync/record/:recordId" element={<OfflineRecordPage />} />
          <Route path="offline-sync/task/:taskId" element={<OfflineTaskPage />} />
          <Route path="offline-sync/clash/:clientId" element={<ClashPage />} />
          <Route path="upgrade" element={<UpgradePage />} />
          <Route path="invite/:token" element={<InviteAcceptPage />} />
          <Route path="help" element={<HelpCentrePage />} />
          <Route path="help/faq" element={<HelpCentrePage view="faq" />} />
          <Route path="help/contact" element={<HelpCentrePage view="contact" />} />
          <Route path="help/articles/:slug" element={<HelpArticlePage />} />
          <Route path="*" element={<Navigate to="/app" replace />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <UnsavedChangesProvider>
        <ThemeProvider>
          <AppConfigProvider app="planner" basePath="/app" db={platformDb}>
            {/* v1345: app-wide help scope — a label outside any page scope still loads its help (2026-11-22). */}
            <FieldHelpScope helpKeys={[]}>
            <PlanningProvider mode="planner" basePath="/app/planning" ProjectBar={PlannerProjectBar}>
              <AuthProvider>
                <FieldCaptureProvider>
                <FieldCaptureStatusBadge />
                <PlannerRoutes />
                <Toaster position="top-right" />
                </FieldCaptureProvider>
              </AuthProvider>
            </PlanningProvider>
            </FieldHelpScope>
          </AppConfigProvider>
        </ThemeProvider>
      </UnsavedChangesProvider>
    </BrowserRouter>
  )
}
