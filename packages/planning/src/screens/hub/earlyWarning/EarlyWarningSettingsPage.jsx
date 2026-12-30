/**
 * v1365 — organisation early-warning thresholds (E4, middle layer). PMO admin / account owner edit;
 * a project manager can still set their own for one project on the project page.
 * Platform /pmo/planning/early-warning/settings · Simulator /simulator/pmo/planning/early-warning/settings.
 */
import ThresholdsEditor from './ThresholdsEditor.jsx'
import { ModuleOffNotice, muted, useEarlyWarningAccess } from './earlyWarningCommon.jsx'

export default function EarlyWarningSettingsPage() {
  const { available, loading } = useEarlyWarningAccess()
  return (
    <div className="text-gray-900 dark:text-gray-100 px-4 py-6">
      <div className="max-w-4xl mx-auto space-y-4">
        <div>
          <h1 className="text-xl font-semibold text-gray-900 dark:text-white">Early Warning Thresholds</h1>
          <p className={`text-sm ${muted}`}>When each signal shows Watch or At risk for your organisation&apos;s projects.</p>
        </div>
        {loading && <p className={`text-sm ${muted}`}>Loading…</p>}
        {!loading && !available && <ModuleOffNotice />}
        {!loading && available && <ThresholdsEditor scope="organisation" />}
      </div>
    </div>
  )
}
