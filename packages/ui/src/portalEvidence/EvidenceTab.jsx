/**
 * v1371 — Evidence tab of a portal (P6, P10): every member can add drafts; the project manager or a PMO admin
 * publishes them. Opening a row goes to the routed evidence page (rule 65).
 */
import { useNavigate } from 'react-router-dom'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { evidenceAction } from '@nidus/shared/portalEvidence/portalService.js'
import SimpleRecordList from '../SimpleRecordList'
import RowActionButton from '../RowActionButton.jsx'
import { EvidenceStatus, muted, primaryBtn, smallBtn } from './common.jsx'

export default function EvidenceTab({ portal, state, dates, run, confirm }) {
  const { db, app } = useAppConfig()
  const navigate = useNavigate()
  const milestoneName = (id) => state.milestones.find((m) => m.id === id)?.name || '—'
  const open = (r, edit = false) => navigate(`evidence/${encodeURIComponent(r.reference || r.id)}${edit ? '/edit' : ''}`)

  const act = async (r, action) => {
    if (action === 'delete') {
      const ok = await confirm({ title: `Delete evidence ${r.reference || r.title}?`, message: 'Its files are no longer shown to guests.', confirmLabel: 'Delete', danger: true })
      if (!ok) return
    }
    const messages = {
      publish: 'Guests can now see this evidence.',
      unpublish: 'This evidence is back to draft. Guests no longer see it.',
      delete: 'The evidence is removed.',
    }
    await run(() => evidenceAction(db, r.id, action), {
      recordId: r.reference || r.title,
      operation: action === 'delete' ? 'deleted' : 'updated',
      message: messages[action],
    })
  }

  const columns = [
    { key: 'title', label: 'Evidence', primary: true },
    { key: 'reference', label: 'Reference' },
    { key: 'milestone', label: 'Milestone', render: (r) => milestoneName(r.milestone_id), sortValue: (r) => milestoneName(r.milestone_id) },
    { key: 'status', label: 'Status', render: (r) => <EvidenceStatus status={r.status} /> },
    { key: 'files', label: 'Files' },
    { key: 'created_by', label: 'Added by' },
    { key: 'published_at', label: 'Published', render: (r) => (r.published_at ? dates.when(r.published_at) : '—'), sortValue: (r) => r.published_at || '' },
    {
      key: 'actions',
      label: 'Actions',
      sortValue: () => '',
      render: (r) => (
        <div className="flex flex-wrap items-center gap-1" onClick={(e) => e.stopPropagation()} role="presentation">
          <RowActionButton variant="view" label={`View ${r.title}`} onClick={() => open(r)} />
          {(state.can_manage || r.status === 'draft') && <RowActionButton variant="edit" label={`Edit ${r.title}`} onClick={() => open(r, true)} />}
          {state.can_manage && r.status === 'draft' && <button type="button" className={smallBtn} onClick={() => act(r, 'publish')}>Publish</button>}
          {state.can_manage && r.status === 'published' && <button type="button" className={smallBtn} onClick={() => act(r, 'unpublish')}>Unpublish</button>}
          {(state.can_manage || r.status === 'draft') && <RowActionButton variant="delete" label={`Delete ${r.title}`} onClick={() => act(r, 'delete')} />}
        </div>
      ),
    },
  ]

  return (
    <section className="space-y-3" aria-label="Evidence">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className={`text-sm ${muted}`}>
          Photos, documents and files that show the work is done. Only published evidence is shown to guests.
        </p>
        <button type="button" className={primaryBtn} onClick={() => navigate('evidence/new')}>Add evidence</button>
      </div>
      <SimpleRecordList
        pageId={`${app}-portal-evidence`}
        columns={columns}
        rows={state.evidence}
        emptyText="No evidence yet."
        searchPlaceholder="Search evidence…"
        exportBaseName={`Evidence ${portal.portal_name}`}
        onRowClick={(r) => open(r)}
      />
    </section>
  )
}
