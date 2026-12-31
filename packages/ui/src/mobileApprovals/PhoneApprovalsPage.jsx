/**
 * v1370 — Phone approvals (M14, the plan's "My approvals"; renamed because v1343 already has a My Approvals page): everything waiting for my decision, oldest first, phone-first.
 * Platform /platform/phone-approvals · Simulator /simulator/phone-approvals
 * Default order is oldest first (owner decision M14 — an exception to rule 40.1 recorded in the plan).
 */
import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { useModuleAccess } from '@nidus/shared/hooks/useModuleAccess.js'
import * as api from '@nidus/shared/mobileApprovals/mobileApprovalsService.js'
import { approvalsBase, itemPath } from '@nidus/shared/mobileApprovals/approvalLinks.js'
import SimpleRecordList from '../SimpleRecordList'
import { ErrorLine, MODULE_CODE, ModuleOff, PageTitle, formatWhen, primaryBtn, secondaryBtn } from './common.jsx'

export default function PhoneApprovalsPage() {
  const { db, app } = useAppConfig()
  const navigate = useNavigate()
  const access = useModuleAccess(MODULE_CODE)
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const base = approvalsBase(app)
  const sim = app === 'simulator'

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const data = await api.getInbox(db)
      setRows(data?.items || [])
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

  const columns = [
    { key: 'requested_at', label: 'Waiting since', primary: true, render: (r) => formatWhen(r.requested_at), sortValue: (r) => r.requested_at },
    { key: 'type_label', label: 'Type' },
    { key: 'item_ref', label: 'Reference' },
    { key: 'title', label: 'Title' },
    { key: 'project_code', label: 'Project' },
    { key: 'requester_name', label: 'Requested by' },
    { key: 'days_waiting', label: 'Days waiting', sortValue: (r) => Number(r.days_waiting) || 0 },
  ]

  return (
    <div className="text-gray-900 dark:text-gray-100 px-4 py-6">
      <div className="max-w-5xl mx-auto space-y-4">
        <PageTitle
          title="Phone approvals"
          subtitle={sim ? 'Practice approvals waiting for your decision, oldest first.' : 'Everything waiting for your decision, oldest first.'}
        >
          {access.available && (
            <>
              <Link to={`${base}/update`} className={primaryBtn}>Quick update</Link>
              <Link to={sim ? '/simulator/approval-alerts' : '/platform/approval-alerts'} className={secondaryBtn}>Approval alerts</Link>
            </>
          )}
        </PageTitle>
        {!access.loading && !access.available && <ModuleOff />}
        <ErrorLine message={error} />
        {access.available && (
          <SimpleRecordList
            pageId={`${app}-phone-approvals`}
            columns={columns}
            rows={rows}
            loading={loading}
            emptyText="Nothing is waiting for you."
            searchPlaceholder="Search approvals…"
            exportBaseName="Phone approvals"
            rowKey={(r) => `${r.item_type}:${r.item_id}`}
            onRowClick={(r) => navigate(itemPath(app, r.item_type, r.item_ref))}
          />
        )}
      </div>
    </div>
  )
}
