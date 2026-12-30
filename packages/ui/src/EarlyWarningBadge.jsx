/**
 * v1365 — early-warning level chip (On track / Watch / At risk). Light and dark (rule 28.1).
 * Renders nothing without a level, so pages without the Early Warning module stay unchanged.
 *
 * @param {{ level?: string|null, to?: string|null, size?: 'sm'|'md', className?: string }} props
 */
import { AlertTriangle, CheckCircle2, Eye } from 'lucide-react'
import { Link } from 'react-router-dom'
import { levelClasses, levelLabel } from '@nidus/shared/services/earlyWarningService'

const ICONS = { at_risk: AlertTriangle, watch: Eye, on_track: CheckCircle2 }

export default function EarlyWarningBadge({ level, to = null, size = 'sm', className = '' }) {
  if (!level || !ICONS[level]) return null
  const Icon = ICONS[level]
  const chip = (
    <span
      className={`inline-flex items-center gap-1 rounded-full border font-medium ${size === 'md' ? 'px-3 py-1 text-sm' : 'px-2 py-0.5 text-xs'} ${levelClasses(level)} ${className}`}
      title={`Early warning: ${levelLabel(level)}`}
    >
      <Icon className={size === 'md' ? 'h-4 w-4' : 'h-3 w-3'} aria-hidden="true" />
      {levelLabel(level)}
    </span>
  )
  if (!to) return chip
  return (
    <Link to={to} aria-label={`Early warning: ${levelLabel(level)}. Open the Early Warning page`} className="focus:outline-none focus:ring-2 focus:ring-blue-500 rounded-full">
      {chip}
    </Link>
  )
}
