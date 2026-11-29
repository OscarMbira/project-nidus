import { useEffect, useState } from 'react'
import { useNavigate, useParams, useLocation } from 'react-router-dom'
import toast from 'react-hot-toast'
import { ArrowLeft, Download, Copy } from 'lucide-react'
import { RowActionButton } from '@nidus/ui'
import {
  getTemplateBySlug,
  roleKeyFromPath,
  isSimRoleKey,
  getTemplateListPath,
} from '../../components/processTemplates/processTemplatesRegistry'
import {
  getTemplateService,
  canEditMasterTemplate,
  canCopyTemplate,
} from '../../services/processTemplatesService'
import { platformDb } from '@nidus/supabase'
import TemplateCopyModal from '../../components/processTemplates/TemplateCopyModal'
import { useProcessTemplateScope } from '../../components/processTemplates/ProcessTemplateProjectScope'
import { exportListToPrint } from '@nidus/shared/utils/exportUtils'
import DetailAuditTabList from '@nidus/ui/DetailAuditTabList'
import AuditDetailsPanel from '@nidus/ui/AuditDetailsPanel'
import AuditCard from '@nidus/ui/AuditCard'
import AuditField from '@nidus/ui/AuditField'
import AuditTimestampPair from '@nidus/ui/AuditTimestampPair'
import { humanizeAuditToken, resolveAuditUserLabels } from '@nidus/shared/utils/auditDisplayUtils'
import ProcurementPlanFields, { PROCUREMENT_PLAN_TABS } from '../../components/processTemplates/ProcurementPlanFields'

const DETAIL_COLS = [
  { key: 'reference_code', label: 'Reference' },
  { key: 'title', label: 'Title' },
  { key: 'description', label: 'Description' },
  { key: 'status', label: 'Status' },
  { key: 'is_master', label: 'Master' },
]

export default function ProcessTemplateDetailPage({ roleKey: roleKeyProp, sim: simProp }) {
  const navigate = useNavigate()
  const { slug, id } = useParams()
  const location = useLocation()
  const template = getTemplateBySlug(slug)
  const roleKey = roleKeyProp || roleKeyFromPath(location.pathname)
  const sim = simProp ?? isSimRoleKey(roleKey)
  const listPath = getTemplateListPath(roleKey, slug)
  const { projectId: scopeProjectId } = useProcessTemplateScope(roleKey)
  const [row, setRow] = useState(null)
  const [loading, setLoading] = useState(true)
  const [userId, setUserId] = useState(null)
  const [copyOpen, setCopyOpen] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [activeTab, setActiveTab] = useState('details')
  const [auditUserLabels, setAuditUserLabels] = useState({})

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
        if (!cancelled) setRow(data)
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

  const isProcurementPlan = slug === 'procurement-management-plan'
  const recordKey = row.reference_code || row.id
  const canEdit = canEditMasterTemplate(roleKey, row, userId)
  const canCopy = canCopyTemplate(roleKey) && row.is_master
  const copyProjectId = row.is_master ? scopeProjectId : (row.project_id || row.practice_project_id)

  const handleExport = (fmt) => {
    const exportRow = {
      ...row,
      is_master: row.is_master ? 'Yes' : 'No',
      notes: row.document_data?.notes || '',
    }
    const cols = [...DETAIL_COLS, { key: 'notes', label: 'Notes' }]
    if (fmt === 'print') exportListToPrint(cols, [exportRow], `${slug}-${id}`, template.label)
    setExportOpen(false)
  }

  return (
    <div className={`w-full px-3 sm:px-4 lg:px-5 xl:px-6 py-6 mx-auto space-y-4 ${isProcurementPlan ? 'max-w-5xl' : 'max-w-3xl'}`}>
      <button
        type="button"
        onClick={() => navigate(-1)}
        className="text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white mb-4 flex items-center gap-2"
      >
        <ArrowLeft className="h-4 w-4" />
        Back
      </button>

      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-gray-900 dark:text-gray-100">{row.title || 'Untitled'}</h1>
          <p className="text-sm text-gray-700 dark:text-gray-200 mt-1">{recordKey}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canEdit && (
            <RowActionButton
              variant="edit"
              label="Edit template"
              onClick={() => navigate(`${listPath}/${recordKey}/edit`)}
            />
          )}
          {canCopy && (
            <button
              type="button"
              onClick={() => setCopyOpen(true)}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-blue-600 text-sm text-blue-700 dark:text-blue-300 hover:bg-blue-900/30"
            >
              <Copy className="h-4 w-4" />
              Copy to workspace
            </button>
          )}
          <div className="relative">
            <button
              type="button"
              onClick={() => setExportOpen((o) => !o)}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-600 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800"
            >
              <Download className="h-4 w-4" />
              Export
            </button>
            {exportOpen && (
              <div className="absolute right-0 mt-1 z-10 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 py-1 min-w-[100px]">
                <button type="button" onClick={() => handleExport('print')} className="block w-full text-left px-3 py-1.5 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800">
                  Print
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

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
            <AuditField label="Title" value={row.title} />
            <AuditField label="Status" value={humanizeAuditToken(row.status)} />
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

      {activeTab === 'details' && (
      <dl className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900/50 divide-y divide-gray-200 dark:divide-gray-800">
        <div className="px-4 py-3 grid grid-cols-3 gap-2">
          <dt className="text-sm text-gray-500 dark:text-gray-400">Status</dt>
          <dd className="col-span-2 text-sm text-gray-900 dark:text-gray-100 capitalize">{row.status}</dd>
        </div>
        <div className="px-4 py-3 grid grid-cols-3 gap-2">
          <dt className="text-sm text-gray-500 dark:text-gray-400">Type</dt>
          <dd className="col-span-2 text-sm text-gray-900 dark:text-gray-100">{row.is_master ? 'Master template' : 'Workspace copy'}</dd>
        </div>
        <div className="px-4 py-3 grid grid-cols-3 gap-2">
          <dt className="text-sm text-gray-500 dark:text-gray-400">Description</dt>
          <dd className="col-span-2 text-sm text-gray-900 dark:text-gray-100 whitespace-pre-wrap">{row.description || '—'}</dd>
        </div>
        <div className="px-4 py-3 grid grid-cols-3 gap-2">
          <dt className="text-sm text-gray-500 dark:text-gray-400">{isProcurementPlan ? 'Additional notes' : 'Document notes'}</dt>
          <dd className="col-span-2 text-sm text-gray-900 dark:text-gray-100 whitespace-pre-wrap">{row.document_data?.notes || '—'}</dd>
        </div>
      </dl>
      )}

      {isProcurementPlan && activeTab !== 'details' && activeTab !== 'audit' && (
        <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-5">
          <ProcurementPlanFields value={row.document_data} readOnly section={activeTab} />
        </div>
      )}

      <TemplateCopyModal
        open={copyOpen}
        master={row}
        slug={slug}
        projectId={copyProjectId}
        sim={sim}
        onClose={() => setCopyOpen(false)}
      />
    </div>
  )
}
