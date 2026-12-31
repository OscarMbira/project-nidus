import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { Suspense, lazy } from 'react'
import { Toaster } from 'react-hot-toast'
import { UnsavedChangesProvider } from '@nidus/shared/context/UnsavedChangesContext'
import { LanguageProvider } from '@nidus/shared/context/LanguageContext'
import { AppConfigProvider } from '@nidus/shared/context/AppConfigContext'
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import { PlanningProvider } from '@nidus/planning/context/PlanningContext.jsx'
import { platformDb } from '@nidus/supabase'
import ErrorBoundary from './components/ErrorBoundary'

import OfflineIndicator from './components/pwa/OfflineIndicator'
import { FieldCaptureProvider } from '@nidus/shared/fieldCapture/FieldCaptureContext.jsx'
import FieldCaptureStatusBadge from '@nidus/ui/fieldCapture/FieldCaptureStatusBadge.jsx'
import PWAUpdatePrompt from './components/pwa/PWAUpdatePrompt'
import { PublicRouteElements } from './routes/publicRoutes'
import { AuthRouteElements } from './routes/authRoutes'
import { PlatformRouteElements } from './routes/platformRoutes'
import * as RC from './routes/routeCommon'

const { PWAInstallPrompt } = RC

// v1239: shared planning screens get the app's own project picker (it uses this app's project service).
const PlanningProjectBar = lazy(() => import('./components/planning/PlanningProjectBar'))

/** Platform-only SPA shell (v730 monorepo). */
export default function App() {
  return (
    <ErrorBoundary>
      <Toaster
        position="top-right"
        toastOptions={{
          duration: 4000,
          style: { background: '#363636', color: '#fff' },
          success: { duration: 3000, iconTheme: { primary: '#10b981', secondary: '#fff' } },
          error: { duration: 4000, iconTheme: { primary: '#ef4444', secondary: '#fff' } },
        }}
      />
      <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <AppConfigProvider app="platform" basePath="" db={platformDb}>
          {/* v1345: app-wide help scope — a label outside any page scope still loads its help (2026-11-22). */}
          <FieldHelpScope helpKeys={[]}>
        <PlanningProvider mode="platform" basePath="/pm/planning" ProjectBar={PlanningProjectBar} headerProjectPicker>
        <LanguageProvider>
          <UnsavedChangesProvider>
          <FieldCaptureProvider>
            <OfflineIndicator />
            <FieldCaptureStatusBadge />
            <PWAUpdatePrompt />
            <Routes>
              {PublicRouteElements()}
              {PlatformRouteElements()}
              {AuthRouteElements()}
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
            <Suspense fallback={null}>
              <PWAInstallPrompt />
            </Suspense>
          </FieldCaptureProvider>
          </UnsavedChangesProvider>
        </LanguageProvider>
        </PlanningProvider>
          </FieldHelpScope>
        </AppConfigProvider>
      </BrowserRouter>
    </ErrorBoundary>
  )
}
