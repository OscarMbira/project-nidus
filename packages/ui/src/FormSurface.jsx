/**
 * Wraps create/edit forms as a modal overlay or an in-page panel (PMO oversight).
 * @param {'modal'|'page'} variant
 * @param {string|null} backLabel - when set (page variant only), shows a "← {backLabel}" link
 *   above the panel that calls onClose, for forms drilled into from a list/register.
 */
import { ArrowLeft, X } from 'lucide-react'

export default function FormSurface({
  variant = 'modal',
  title,
  subtitle = null,
  icon: Icon = null,
  onClose,
  children,
  maxWidthClass = 'max-w-4xl',
  className = '',
  backLabel = null,
}) {
  const header = (
    <div className="sticky top-0 z-10 bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700 px-6 py-4 flex items-center justify-between">
      <div className="flex items-center gap-3 min-w-0">
        {Icon ? <Icon className="h-6 w-6 text-blue-600 dark:text-blue-400 shrink-0" /> : null}
        <div className="min-w-0">
          <h2 className="text-2xl font-bold text-gray-900 dark:text-white">{title}</h2>
          {subtitle ? (
            <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">{subtitle}</p>
          ) : null}
        </div>
      </div>
      <button
        type="button"
        onClick={onClose}
        className="text-gray-500 dark:text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 shrink-0"
        aria-label="Close"
      >
        <X className="h-6 w-6" />
      </button>
    </div>
  )

  const panel = (
    <div
      className={`bg-white dark:bg-gray-800 rounded-lg shadow-xl w-full flex flex-col ${
        variant === 'page' ? '' : `${maxWidthClass} max-h-[90vh] overflow-hidden`
      } ${className}`}
    >
      {header}
      <div className={variant === 'page' ? 'flex-1' : 'overflow-y-auto flex-1'}>{children}</div>
    </div>
  )

  if (variant === 'page') {
    return (
      <div className="mt-6">
        {backLabel ? (
          <button
            type="button"
            onClick={onClose}
            className="mb-3 inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-300"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to {backLabel}
          </button>
        ) : null}
        <div className="rounded-xl border border-gray-200 dark:border-gray-600 overflow-hidden shadow-sm">{panel}</div>
      </div>
    )
  }

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      {panel}
    </div>
  )
}

/** Use full-page forms on PM/PMO register routes (not modals). */
export function resolveOversightFormVariant(pathname = '') {
  if (!pathname) return 'modal'
  if (/\/pm\/controls\//.test(pathname)) return 'page'
  if (/\/pmo\/oversight\//.test(pathname)) return 'page'
  if (/\/pmo\/registers\//.test(pathname)) return 'page'
  if (/\/pmo\/delays\/templates/.test(pathname)) return 'page'
  // Delay register list routes (platform / PM / simulator) — view & edit are in-page, not modals
  if (/\/(?:platform\/)?delays(?:\/drafts)?(?:\/|$|\?)/.test(pathname)) return 'page'
  if (/\/pm\/delays(?:\/drafts)?(?:\/|$|\?)/.test(pathname)) return 'page'
  if (/\/simulator\/(?:pm\/)?delays(?:\/drafts)?(?:\/|$|\?)/.test(pathname)) return 'page'
  if (/\/projects\/[^/]+\/risks(?:\/|$|\?)/.test(pathname)) return 'page'
  if (/\/risks\/register/.test(pathname)) return 'page'
  if (/\/simulator\/pm\/controls\//.test(pathname)) return 'page'
  if (/\/simulator\/pmo\/oversight\//.test(pathname)) return 'page'
  if (/\/simulator\/pmo\/registers\//.test(pathname)) return 'page'
  if (/\/simulator\/pmo\/delays\/templates/.test(pathname)) return 'page'
  return 'modal'
}
