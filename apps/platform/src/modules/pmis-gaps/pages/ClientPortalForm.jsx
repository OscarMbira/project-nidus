/**
 * Client Portal (GAP-07) — create/edit form. v963 Phase 10.
 * Routed page per rule 65. project_id is required (client_portal_configs.project_id NOT NULL)
 * so the project picker is mandatory here, unlike Intake Forms' optional one. The project link
 * is fixed at creation — not editable afterwards (a portal belonging to a different project is
 * effectively a different portal).
 */
import { useState, useEffect, useMemo } from 'react'
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import FieldLabelWithHelp from '@nidus/ui/FieldLabelWithHelp'
import { useParams, useNavigate } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { useSuccessModal } from '@nidus/shared/hooks/useSuccessModal'
import { useUnsavedChangesGuard } from '@nidus/shared/context/UnsavedChangesContext'
import { getPortal, createPortal, updatePortal, listProjectOptions } from '../../../services/clientPortalService'

const inputClass = 'w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 text-sm'

function ClientPortalFormBody({ sim = false }) {
  const { id } = useParams()
  const navigate = useNavigate()
  const { showSuccess, modal } = useSuccessModal()
  const isEdit = !!id
  const backPath = isEdit ? '../..' : '..'

  const [loading, setLoading] = useState(isEdit)
  const [saving, setSaving] = useState(false)
  const [projects, setProjects] = useState([])
  const [form, setForm] = useState({ portal_name: '', project_id: '', is_active: true, audience: 'client' })
  const [portalId, setPortalId] = useState(null)
  const [initialSnapshot, setInitialSnapshot] = useState(null)

  useEffect(() => {
    let cancelled = false
    listProjectOptions({ sim }).then((rows) => { if (!cancelled) setProjects(rows || []) }).catch(() => {})
    return () => { cancelled = true }
  }, [sim])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      if (!isEdit) {
        setInitialSnapshot(JSON.stringify(form))
        return
      }
      setLoading(true)
      const p = await getPortal(id, { sim })
      if (cancelled) return
      if (p) {
        const next = { portal_name: p.portal_name || '', project_id: p.project_id || '', is_active: p.is_active !== false, audience: p.audience || 'client' }
        setPortalId(p.id)
        setForm(next)
        setInitialSnapshot(JSON.stringify(next))
      }
      setLoading(false)
    })()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, isEdit, sim])

  const isDirty = useMemo(() => initialSnapshot !== null && JSON.stringify(form) !== initialSnapshot, [form, initialSnapshot])
  const { requestNavigation, confirmDiscard } = useUnsavedChangesGuard(isDirty, 'You have unsaved changes to this client portal.')

  const handleChange = (field, value) => setForm((prev) => ({ ...prev, [field]: value }))

  const handleSave = async () => {
    if (!form.portal_name.trim() || (!isEdit && !form.project_id)) return
    setSaving(true)
    try {
      const record = isEdit
        ? await updatePortal(portalId || id, { portal_name: form.portal_name.trim(), is_active: form.is_active, audience: form.audience }, { sim })
        : await createPortal({ portal_name: form.portal_name.trim(), project_id: form.project_id, is_active: true, audience: form.audience }, { sim })
      setSaving(false)
      showSuccess({
        recordId: record?.portal_name || form.portal_name,
        operation: isEdit ? 'updated' : 'created',
        onOk: () => navigate(backPath, { replace: true }),
      })
    } catch {
      setSaving(false)
    }
  }

  const handleCancel = () => {
    if (isDirty) confirmDiscard(() => navigate(backPath))
    else requestNavigation(backPath)
  }

  if (loading) {
    return <div className="p-8 text-gray-500 dark:text-gray-400">Loading…</div>
  }

  return (
    <div className="p-4 sm:p-6 max-w-3xl mx-auto space-y-6">
      <button type="button" onClick={handleCancel} className="inline-flex items-center gap-1 text-sm text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200">
        <ArrowLeft className="h-4 w-4" />
        Back to Client Portal
      </button>

      <h1 className="text-2xl font-bold text-gray-900 dark:text-white">{isEdit ? 'Edit Client Portal' : 'New Client Portal'}</h1>

      <div className="space-y-4 bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-5">
        <div>
          <FieldLabelWithHelp helpKey="public.client_portals.portal_name" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1" required>Portal name *</FieldLabelWithHelp>
          <input type="text" value={form.portal_name} onChange={(e) => handleChange('portal_name', e.target.value)} className={inputClass} />
        </div>
        <div>
          <FieldLabelWithHelp helpKey="public.client_portals.project_id" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1" required listOptions={false}>Project *</FieldLabelWithHelp>
          <select value={form.project_id} onChange={(e) => handleChange('project_id', e.target.value)} disabled={isEdit} className={`${inputClass} disabled:opacity-60`}>
            <option value="">Select a project…</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.project_name}</option>)}
          </select>
        </div>
        <div>
          {/* v1371 (P7): Client or Donor changes only the wording guests see. */}
          <FieldLabelWithHelp helpKey="public.client_portals.audience" htmlFor="client-portal-audience" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Audience</FieldLabelWithHelp>
          <select id="client-portal-audience" value={form.audience} onChange={(e) => handleChange('audience', e.target.value)} className={inputClass}>
            <option value="client">Client</option>
            <option value="donor">Donor</option>
          </select>
        </div>
        {isEdit && (
          <FieldLabelWithHelp helpKey="public.client_portals.is_active" className="inline-flex items-center gap-2">
            <input type="checkbox" checked={form.is_active} onChange={(e) => handleChange('is_active', e.target.checked)} />
            <span className="text-sm text-gray-700 dark:text-gray-300">Active</span>
          </FieldLabelWithHelp>
        )}
      </div>

      <div className="flex items-center gap-3">
        <button type="button" onClick={handleSave} disabled={saving || !form.portal_name.trim() || (!isEdit && !form.project_id)} className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-lg text-sm font-medium">
          {saving ? 'Saving…' : 'Save'}
        </button>
        <button type="button" onClick={handleCancel} className="px-4 py-2 bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 text-gray-900 dark:text-gray-100 rounded-lg text-sm font-medium">
          Cancel
        </button>
      </div>
      {modal}
    </div>
  )
}

// v1345 slice 4: field help for this component (public.client_portals.<column>). It carries its own scope,
// so every page that renders it shows the help.
const HELP_KEYS = [
  'portal_name', 'project_id', 'is_active', 'audience',
].map((name) => `public.client_portals.${name}`)

export default function ClientPortalForm(props) {
  return (
    <FieldHelpScope helpKeys={HELP_KEYS}>
      <ClientPortalFormBody {...props} />
    </FieldHelpScope>
  )
}
