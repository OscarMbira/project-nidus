/**
 * v1369 — "Waiting to sync" badge (F7), shown on every page while the module is on and something is waiting,
 * needs attention, or the device is offline. Opens the Offline & sync page.
 */
import { Link } from 'react-router-dom'
import { AlertTriangle, CloudUpload, WifiOff } from 'lucide-react'
import { useFieldCapture } from '@nidus/shared/fieldCapture/FieldCaptureContext.jsx'
import { offlineBase } from './common.jsx'
import FieldCaptureSignOutGuard from './FieldCaptureSignOutGuard.jsx'

export default function FieldCaptureStatusBadge() {
  return (
    <>
      <StatusPill />
      <FieldCaptureSignOutGuard />
    </>
  )
}

function StatusPill() {
  const fc = useFieldCapture()
  if (!fc.moduleOn) return null
  const { waiting, attention } = fc.summary
  if (!fc.offlineMode && waiting === 0 && attention === 0) return null
  const tone = attention > 0
    ? 'bg-red-600 text-white'
    : fc.offlineMode ? 'bg-amber-500 text-gray-900' : 'bg-blue-600 text-white'
  const Icon = attention > 0 ? AlertTriangle : fc.offlineMode ? WifiOff : CloudUpload
  const text = attention > 0
    ? `${attention} need${attention === 1 ? 's' : ''} attention`
    : waiting > 0 ? `Waiting to sync: ${waiting}` : fc.practiseOffline ? 'Practising offline' : 'Offline'
  return (
    <Link
      to={offlineBase(fc.app)}
      data-testid="field-capture-badge"
      className={`fixed bottom-4 left-4 z-[90] inline-flex items-center gap-2 rounded-full px-3 py-2 text-sm font-medium shadow-lg ${tone} focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500`}
      aria-live="polite"
    >
      <Icon className="h-4 w-4" aria-hidden="true" />
      {text}
      {fc.syncing && <span className="text-xs opacity-80">· syncing…</span>}
    </Link>
  )
}
