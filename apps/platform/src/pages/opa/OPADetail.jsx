import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { RowActionButton } from '@nidus/ui'
import { deleteOPA, getOPAById } from '../../services/opaService'
import { platformDb } from '@nidus/supabase'
import { resolveTemplateProvenanceBatch } from '@nidus/shared/services/pmTemplateOverrideService.js'
import ExportRecordMenu from '@nidus/ui/ExportRecordMenu'
import DetailAuditTabList from '@nidus/ui/DetailAuditTabList'
import AuditDetailsPanel from '@nidus/ui/AuditDetailsPanel'
import AuditCard from '@nidus/ui/AuditCard'
import AuditField from '@nidus/ui/AuditField'
import AuditTimestampPair from '@nidus/ui/AuditTimestampPair'
import { humanizeAuditToken, resolveAuditUserLabels } from '@nidus/shared/utils/auditDisplayUtils'

export default function OPADetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [row, setRow] = useState(null)
  const [err, setErr] = useState(null)
  const [loading, setLoading] = useState(true)
  // v807 Gap 4: if this OPA was copied from a Global template, link back to it.
  const [provenance, setProvenance] = useState(null)
  const [activeTab, setActiveTab] = useState('details')
  const [auditUserLabels, setAuditUserLabels] = useState({})

  useEffect(() => {
    if (activeTab !== 'audit' || !row) return
    ;(async () => {
      const labels = await resolveAuditUserLabels(platformDb, [row.created_by])
      setAuditUserLabels(labels)
    })()
  }, [activeTab, row])

  useEffect(() => {
    let c = false
    ;(async () => {
      setLoading(true)
      const { data, error } = await getOPAById(id)
      if (c) return
      if (error) setErr(error.message)
      setRow(data)
      setLoading(false)
      if (data?.pm_template_node_id) {
        try {
          const map = await resolveTemplateProvenanceBatch(platformDb, [data.pm_template_node_id])
          if (!c) setProvenance(map.get(data.pm_template_node_id) || null)
        } catch {
          if (!c) setProvenance(null)
        }
      }
    })()
    return () => {
      c = true
    }
  }, [id])

  const sections = useMemo(() => {
    if (!row) return []
    return [
      {
        title: 'Summary',
        fields: [
          { key: 'title', label: 'Title' },
          { key: 'description', label: 'Description' },
          { key: 'opa_type', label: 'OPA type' },
          { key: 'status', label: 'Status' },
          { key: 'version', label: 'Version' },
          { key: 'is_on_hold', label: 'On hold' },
          { key: 'on_hold_reason', label: 'On-hold reason' },
        ],
      },
      {
        title: 'Document',
        fields: [
          { key: 'document_reference', label: 'Document reference' },
          { key: 'effective_date', label: 'Effective date' },
          { key: 'expiry_date', label: 'Expiry date' },
          { key: 'tags_display', label: 'Tags' },
        ],
      },
      {
        title: 'Notes',
        fields: [{ key: 'notes', label: 'Notes' }],
      },
    ]
  }, [row])

  const record = useMemo(() => {
    if (!row) return {}
    return {
      ...row,
      is_on_hold: row.is_on_hold ? 'Yes' : 'No',
      tags_display: Array.isArray(row.tags) ? row.tags.join('\n') : '',
      category: row.category?.name,
    }
  }, [row])

  const handleDelete = async () => {
    if (!window.confirm('Delete this OPA record?')) return
    const { error } = await deleteOPA(id)
    if (error) {
      alert(error.message)
      return
    }
    navigate('/platform/opa')
  }

  if (loading) return <div className="p-8 text-gray-600 dark:text-gray-400">Loading…</div>
  if (err || !row)
    return (
      <div className="p-8 text-red-600 dark:text-red-400">
        {err || 'Not found'}
      </div>
    )

  return (
    <div className="max-w-4xl mx-auto px-4 py-8">
      <button type="button" onClick={() => navigate(-1)} className="inline-flex items-center gap-2 text-gray-600 dark:text-gray-400 mb-6">
        <ArrowLeft className="h-4 w-4" /> Back
      </button>
      <div className="flex flex-wrap justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">{row.title}</h1>
          {provenance && (
            <Link
              to={`/app/pmo/template-library/preview/${provenance.id}`}
              className="mt-1 inline-block text-sm text-emerald-600 hover:underline dark:text-emerald-400"
            >
              Copied from Global Template: {provenance.name} →
            </Link>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <ExportRecordMenu sections={sections} record={record} baseFilename={`OPA_${row.id}`} />
          <RowActionButton
            variant="edit"
            label="Edit OPA"
            onClick={() => navigate(`/platform/opa/${id}/edit`)}
          />
          <RowActionButton variant="delete" label="Delete OPA" onClick={handleDelete} />
        </div>
      </div>

      <div className="mb-4">
        <DetailAuditTabList activeTab={activeTab} onChange={setActiveTab} />
      </div>

      {activeTab === 'audit' ? (
        <AuditDetailsPanel description="Who created this OPA record, and how it is classified.">
          <AuditCard title="Identity" description="How this OPA record is labelled and tracked.">
            <AuditField label="Title" value={row.title} />
            <AuditField label="Status" value={humanizeAuditToken(row.status)} />
          </AuditCard>
          <AuditCard title="Classification" description="How this OPA record is categorised.">
            <AuditField label="Type" value={humanizeAuditToken(row.opa_type)} />
            <AuditField label="Version" value={row.version} />
            <AuditField label="Category" value={row.category?.name} />
          </AuditCard>
          <AuditCard title="Record history" description="When this OPA record was created and last changed.">
            <AuditField label="Created by" value={row.created_by ? auditUserLabels[row.created_by] || null : null} />
            <AuditTimestampPair dateLabel="Created at" value={row.created_at} />
            <AuditTimestampPair dateLabel="Last updated" value={row.updated_at} />
          </AuditCard>
        </AuditDetailsPanel>
      ) : (
      <dl className="grid sm:grid-cols-2 gap-4 bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-6">
        <div>
          <dt className="text-xs uppercase text-gray-500 dark:text-gray-400">Type</dt>
          <dd className="text-gray-900 dark:text-white">{row.opa_type}</dd>
        </div>
        <div>
          <dt className="text-xs uppercase text-gray-500 dark:text-gray-400">Status</dt>
          <dd className="text-gray-900 dark:text-white">{row.status}</dd>
        </div>
        <div>
          <dt className="text-xs uppercase text-gray-500 dark:text-gray-400">Version</dt>
          <dd className="text-gray-900 dark:text-white">{row.version || '—'}</dd>
        </div>
        <div>
          <dt className="text-xs uppercase text-gray-500 dark:text-gray-400">Category</dt>
          <dd className="text-gray-900 dark:text-white">{row.category?.name || '—'}</dd>
        </div>
        <div className="sm:col-span-2">
          <dt className="text-xs uppercase text-gray-500 dark:text-gray-400">Description</dt>
          <dd className="text-gray-900 dark:text-white whitespace-pre-wrap">{row.description || '—'}</dd>
        </div>
        <div className="sm:col-span-2">
          <dt className="text-xs uppercase text-gray-500 dark:text-gray-400">Notes</dt>
          <dd className="text-gray-900 dark:text-white whitespace-pre-wrap">{row.notes || '—'}</dd>
        </div>
      </dl>
      )}
    </div>
  )
}
