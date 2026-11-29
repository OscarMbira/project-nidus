import { useEffect, useState } from 'react'
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import FieldLabelWithHelp from '@nidus/ui/FieldLabelWithHelp'
import { Link, useNavigate, useParams, useLocation } from 'react-router-dom'
import toast from 'react-hot-toast'
import { ArrowLeft, Pause } from 'lucide-react'
import {
  getTemplateBySlug,
  getHubBasePath,
  roleKeyFromPath,
  isSimRoleKey,
  getTemplateListPath,
} from '../../components/processTemplates/processTemplatesRegistry'
import {
  getTemplateService,
  canEditMasterTemplate,
  canCreateMasterTemplate,
} from '../../services/processTemplatesService'
import { platformDb } from '@nidus/supabase'
import { useDraftQueue } from '../../lib/useDraftQueue'
import DetailAuditTabList from '@nidus/ui/DetailAuditTabList'
import AuditDetailsPanel from '@nidus/ui/AuditDetailsPanel'
import AuditCard from '@nidus/ui/AuditCard'
import AuditField from '@nidus/ui/AuditField'
import AuditTimestampPair from '@nidus/ui/AuditTimestampPair'
import { humanizeAuditToken, resolveAuditUserLabels } from '@nidus/shared/utils/auditDisplayUtils'
import { useSuccessModal } from '@nidus/shared/hooks/useSuccessModal'
import { useUnsavedChangesGuard } from '@nidus/shared/context/UnsavedChangesContext'
import ProcurementPlanFields, { emptyProcurementPlan, normalizeProcurementPlan, PROCUREMENT_PLAN_TABS } from '../../components/processTemplates/ProcurementPlanFields'

function ProcessTemplateEditPageBody({ roleKey: roleKeyProp, basePath, sim: simProp }) {
  const { slug, id } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const template = getTemplateBySlug(slug)
  const roleKey = roleKeyProp || roleKeyFromPath(location.pathname)
  const sim = simProp ?? isSimRoleKey(roleKey)
  const listPath = getTemplateListPath(roleKey, slug)
  const entityType = `process_template_${slug.replace(/-/g, '_')}`
  const [row, setRow] = useState(null)
  const isProcurementPlan = slug === 'procurement-management-plan'
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [notes, setNotes] = useState('')
  const [planData, setPlanData] = useState(() => emptyProcurementPlan())
  const [baseline, setBaseline] = useState('')
  const [status, setStatus] = useState('draft')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const { showSuccess, modal: successModal } = useSuccessModal()
  const [userId, setUserId] = useState(null)
  const [activeTab, setActiveTab] = useState('details')
  const [auditUserLabels, setAuditUserLabels] = useState({})
  const currentSnapshot = JSON.stringify({
    title,
    description,
    notes,
    status,
    plan: isProcurementPlan ? normalizeProcurementPlan(planData) : null,
  })
  const isDirty = !saved && Boolean(baseline) && currentSnapshot !== baseline
  const { confirmBack } = useUnsavedChangesGuard(isDirty, 'You have unsaved changes on this template.')

  const { saveDraft } = useDraftQueue(entityType, id, {
    projectId: row?.project_id || row?.practice_project_id,
    formRoute: `${listPath}/${id}/edit`,
  })

  useEffect(() => {
    platformDb.auth.getUser().then(({ data }) => setUserId(data?.user?.id || null))
  }, [])

  useEffect(() => {
    if (activeTab !== 'audit' || !row) return
    let cancelled = false
    ;(async () => {
      const labels = await resolveAuditUserLabels(platformDb, [
        row.created_by,
        row.updated_by,
        row.copied_by,
      ])
      if (!cancelled) setAuditUserLabels(labels || {})
    })()
    return () => { cancelled = true }
  }, [activeTab, row])

  useEffect(() => {
    let cancelled = false
    async function load() {
      setLoading(true)
      try {
        const svc = getTemplateService(slug, { sim })
        const data = await svc.getById(id)
        if (!cancelled) {
          setRow(data)
          setTitle(data.title || '')
          setDescription(data.description || '')
          setNotes(data.document_data?.notes || '')
          const plan = normalizeProcurementPlan(data.document_data)
          setPlanData(plan)
          setStatus(data.status || 'draft')
          setBaseline(JSON.stringify({
            title: data.title || '',
            description: data.description || '',
            notes: data.document_data?.notes || '',
            status: data.status || 'draft',
            plan: slug === 'procurement-management-plan' ? plan : null,
          }))
        }
      } catch (e) {
        toast.error(e?.message || 'Load failed')
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    load()
    return () => { cancelled = true }
  }, [slug, id, sim])

  if (!template || template.kind !== 'new') {
    return <div className="p-6 text-gray-500 dark:text-gray-400">Template not found.</div>
  }

  if (loading) return <p className="p-6 text-gray-500 dark:text-gray-400">Loading…</p>
  if (!row) return <p className="p-6 text-gray-500 dark:text-gray-400">Record not found.</p>

  if (!canEditMasterTemplate(roleKey, row, userId)) {
    return (
      <div className="p-6 text-gray-500 dark:text-gray-400">
        You cannot edit this record.
        <Link to={`${listPath}/${id}`} className="block text-blue-700 dark:text-blue-400 mt-2">View read-only</Link>
      </div>
    )
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setSaving(true)
    try {
      const svc = getTemplateService(slug, { sim })
      const updated = await svc.update(row.id, {
        title: title.trim(),
        description: description.trim() || null,
        document_data: isProcurementPlan
          ? { ...(row.document_data || {}), ...normalizeProcurementPlan(planData), notes: notes.trim() }
          : { ...(row.document_data || {}), notes: notes.trim() },
        status,
        updated_by: userId,
      })
      setSaved(true)
      showSuccess({
        recordId: updated.reference_code || updated.title,
        operation: 'updated',
        message: `${template?.label || 'Template'} updated.`,
        onOk: () => navigate(`${listPath}/${updated.reference_code || updated.id}`),
      })
    } catch (err) {
      toast.error(err?.message || 'Update failed')
    } finally {
      setSaving(false)
    }
  }

  const handleHold = async () => {
    try {
      const svc = getTemplateService(slug, { sim })
      await svc.setOnHold(row.id)
      await saveDraft({ title, description, notes, status }, id)
      toast.success('Record on hold; draft saved')
      navigate(listPath)
    } catch (err) {
      toast.error(err?.message || 'Hold failed')
    }
  }

  return (
    <div className={`w-full px-3 sm:px-4 lg:px-5 xl:px-6 py-6 mx-auto space-y-4 ${isProcurementPlan ? 'max-w-5xl' : 'max-w-3xl'}`}>
      <button
        type="button"
        onClick={() => confirmBack()}
        className="text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white mb-4 flex items-center gap-2"
      >
        <ArrowLeft className="h-4 w-4" />
        Back
      </button>
      <h1 className="text-xl font-bold text-gray-900 dark:text-gray-100">Edit {template.label}</h1>

      <DetailAuditTabList
        activeTab={activeTab}
        onChange={setActiveTab}
        ariaLabel="Template sections"
        tabs={isProcurementPlan ? PROCUREMENT_PLAN_TABS : undefined}
      />

      {activeTab === 'audit' && (
        <AuditDetailsPanel description="Who created or changed this template, and how it is classified.">
          <AuditCard title="Identity" description="How this template is labelled and tracked.">
            <AuditField label="Reference" value={row.reference_code} />
            <AuditField label="Title" value={title || row.title} />
            <AuditField label="Status" value={humanizeAuditToken(status || row.status)} />
          </AuditCard>
          <AuditCard title="Classification" description="Where this template sits.">
            <AuditField label="Type" value={row.is_master ? 'Master template' : 'Workspace copy'} />
          </AuditCard>
          <AuditCard title="Record history" description="When this template was created and last changed.">
            <AuditField label="Created by" value={row.created_by ? auditUserLabels[row.created_by] || null : null} />
            <AuditTimestampPair dateLabel="Created at" value={row.created_at} />
            <AuditField label="Updated by" value={row.updated_by ? auditUserLabels[row.updated_by] || null : null} />
            <AuditTimestampPair dateLabel="Last updated" value={row.updated_at} />
            <AuditField label="Copied by" value={row.copied_by ? auditUserLabels[row.copied_by] || null : null} />
          </AuditCard>
        </AuditDetailsPanel>
      )}

      {(activeTab === 'details' || (isProcurementPlan && activeTab !== 'audit')) && (
      <form onSubmit={handleSubmit} className="space-y-4 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900/50 p-5">
        {activeTab !== 'details' && (
          <ProcurementPlanFields section={activeTab} value={planData} onChange={setPlanData} />
        )}
        {activeTab === 'details' && (<>
        <FieldLabelWithHelp helpKey="public.process_templates.title" className="block">
          <span className="text-sm text-gray-500 dark:text-gray-400">Title</span>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="mt-1 w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100"
            required
          />
        </FieldLabelWithHelp>
        <FieldLabelWithHelp helpKey="public.process_templates.description" className="block">
          <span className="text-sm text-gray-500 dark:text-gray-400">Description</span>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={3}
            className="mt-1 w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100"
          />
        </FieldLabelWithHelp>
        <FieldLabelWithHelp helpKey="public.process_templates.notes" className="block">
          <span className="text-sm text-gray-700 dark:text-gray-300">{isProcurementPlan ? 'Additional notes' : 'Notes'}</span>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={5}
            className="mt-1 w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 text-sm"
          />
        </FieldLabelWithHelp>
        <FieldLabelWithHelp helpKey="public.process_templates.status" className="block">
          <span className="text-sm text-gray-500 dark:text-gray-400">Status</span>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="mt-1 w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100"
          >
            <option value="draft">Draft</option>
            <option value="active">Active</option>
            <option value="on_hold">On hold</option>
          </select>
        </FieldLabelWithHelp>
        {row.is_master && !canCreateMasterTemplate(roleKey) && (
          <p className="text-xs text-amber-700 dark:text-amber-400">This is a master template — read-only for your role.</p>
        )}
        </>)}
        <div className="flex flex-wrap gap-2 pt-2">
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm hover:bg-blue-500 disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Save changes'}
          </button>
          <button
            type="button"
            onClick={handleHold}
            className="inline-flex items-center gap-1 px-4 py-2 rounded-lg border border-amber-600 text-amber-700 dark:text-amber-300 text-sm"
          >
            <Pause className="h-4 w-4" />
            Put on hold
          </button>
        </div>
      </form>
      )}
      {successModal}
    </div>
  )
}

// v1345 slice 4: field help for this component (public.process_templates.<column>). It carries its own scope,
// so every page that renders it shows the help.
const HELP_KEYS = [
  'title', 'description', 'status',
].map((name) => `public.process_templates.${name}`)

export default function ProcessTemplateEditPage(props) {
  return (
    <FieldHelpScope helpKeys={HELP_KEYS}>
      <ProcessTemplateEditPageBody {...props} />
    </FieldHelpScope>
  )
}
