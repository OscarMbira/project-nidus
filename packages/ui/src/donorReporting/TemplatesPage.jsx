/**
 * v1372 — donor report templates (R5): the system "Standard donor report" (copy only) and the organisation's own.
 * Platform /pmo/admin/donor-report-templates (PMO admin) · Simulator /simulator/practice-donor-report-templates (learner).
 */
import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { useModuleAccess } from '@nidus/shared/hooks/useModuleAccess.js'
import * as api from '@nidus/shared/donorReporting/donorService.js'
import SimpleRecordList from '../SimpleRecordList'
import RowActionButton from '../RowActionButton.jsx'
import { BackButton, Chip, ErrorLine, MODULE_CODE, ModuleOff, PageTitle, primaryBtn } from './common.jsx'

export default function TemplatesPage() {
  const { db, app } = useAppConfig()
  const navigate = useNavigate()
  const access = useModuleAccess(MODULE_CODE)
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const base = api.templatesBase(app)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setData(await api.listTemplates(db))
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }, [db])

  useEffect(() => {
    if (!access.available || !db) return undefined
    let cancelled = false
    Promise.resolve().then(() => { if (!cancelled) load() })
    return () => { cancelled = true }
  }, [access.available, db, load])

  const open = (r) => navigate(`${base}/${r.id}`)
  const columns = [
    { key: 'name', label: 'Template', primary: true },
    { key: 'kind', label: 'Type', render: (r) => (r.is_system ? <Chip tone="blue">System (copy to change)</Chip> : <Chip>Organisation</Chip>), sortValue: (r) => (r.is_system ? 0 : 1) },
    { key: 'frequency_months', label: 'Every', render: (r) => `${r.frequency_months} month${r.frequency_months === 1 ? '' : 's'}` },
    { key: 'sections', label: 'Sections' },
    { key: 'used_by', label: 'Grants using it' },
    { key: 'actions', label: 'Actions', sortValue: () => '', render: (r) => <RowActionButton variant="view" label={`View ${r.name}`} onClick={(e) => { e?.stopPropagation?.(); open(r) }} /> },
  ]

  return (
    <div className="text-gray-900 dark:text-gray-100 px-4 py-6">
      <div className="max-w-5xl mx-auto space-y-4">
        {app === 'simulator' && <BackButton label="Back to donor reports" />}
        <PageTitle title="Donor report templates" subtitle="The sections of a donor report, how often it is due and how long there is to submit it.">
          {access.available && data?.can_edit && <Link to={`${base}/create`} className={primaryBtn}>New template</Link>}
        </PageTitle>
        {!access.loading && !access.available && <ModuleOff />}
        <ErrorLine message={error} />
        {access.available && (
          <SimpleRecordList
            pageId={`${app}-donor-templates`}
            columns={columns}
            rows={data?.templates || []}
            loading={loading}
            onRowClick={open}
            emptyText="No templates."
            searchPlaceholder="Search templates…"
            exportBaseName="Donor report templates"
          />
        )}
      </div>
    </div>
  )
}
