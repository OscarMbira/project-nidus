/**
 * v1371 — Risks & issues tab (P3): only the risks and issues the project manager shares appear in the portal,
 * each with a short summary written for the client or donor.
 */
import { useState } from 'react'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { useUnsavedChangesGuard } from '@nidus/shared/context/UnsavedChangesContext'
import { shareItem, unshareItem } from '@nidus/shared/portalEvidence/portalService.js'
import SimpleRecordList from '../SimpleRecordList'
import SelectField from '../SelectField'
import FieldLabelWithHelp from '../FieldLabelWithHelp.jsx'
import RowActionButton from '../RowActionButton.jsx'
import { ErrorLine, inputClass, muted, panel, primaryBtn, secondaryBtn, useHelpSchema } from './common.jsx'

const typeLabel = (t) => (t === 'risk' ? 'Risk' : 'Issue')

export default function SharedItemsTab({ portal, state, dates, run, confirm }) {
  const { db, app } = useAppConfig()
  const schema = useHelpSchema()
  const [choice, setChoice] = useState('')
  const [summary, setSummary] = useState('')
  const [editing, setEditing] = useState(null)
  const [error, setError] = useState('')
  useUnsavedChangesGuard(Boolean(choice || summary.trim()))

  const sharedKeys = new Set(state.shared.map((s) => `${s.type}:${s.item_id}`))
  const options = state.share_options
    .filter((o) => editing ? `${o.type}:${o.id}` === `${editing.type}:${editing.item_id}` : !sharedKeys.has(`${o.type}:${o.id}`))
    .map((o) => ({ value: `${o.type}:${o.id}`, label: `${typeLabel(o.type)} · ${o.reference ? `${o.reference} · ` : ''}${o.title}` }))

  const reset = () => { setChoice(''); setSummary(''); setEditing(null) }

  const save = async () => {
    setError('')
    if (!choice) { setError('Choose a risk or an issue.'); return }
    if (!summary.trim()) { setError('Write a short summary for the guest.'); return }
    const [type, id] = choice.split(':')
    const done = await run(() => shareItem(db, portal.id, type, id, summary.trim()), {
      recordId: state.share_options.find((o) => o.id === id)?.reference || typeLabel(type),
      operation: editing ? 'updated' : 'created',
      message: editing ? 'The summary guests see is updated.' : 'Guests can now see this item and its summary.',
    })
    if (done) reset()
  }

  const edit = (s) => { setEditing(s); setChoice(`${s.type}:${s.item_id}`); setSummary(s.summary || '') }

  const unshare = async (s) => {
    const ok = await confirm({ title: `Stop sharing ${s.reference || s.title}?`, message: 'Guests no longer see it. The risk or issue itself is not changed.', confirmLabel: 'Stop sharing', danger: true })
    if (!ok) return
    await run(() => unshareItem(db, s.id), { recordId: s.reference || s.title, operation: 'deleted', message: 'The item is no longer shared.' })
  }

  const columns = [
    { key: 'title', label: 'Title', primary: true },
    { key: 'type', label: 'Type', render: (s) => typeLabel(s.type) },
    { key: 'reference', label: 'Reference' },
    { key: 'status', label: 'Status' },
    { key: 'summary', label: 'Summary for guests' },
    { key: 'shared_at', label: 'Shared', render: (s) => dates.when(s.shared_at), sortValue: (s) => s.shared_at || '' },
    {
      key: 'actions',
      label: 'Actions',
      sortValue: () => '',
      render: (s) => (state.can_manage ? (
        <div className="flex gap-1" onClick={(e) => e.stopPropagation()} role="presentation">
          <RowActionButton variant="edit" label={`Edit summary of ${s.title}`} onClick={() => edit(s)} />
          <RowActionButton variant="delete" label={`Stop sharing ${s.title}`} onClick={() => unshare(s)} />
        </div>
      ) : null),
    },
  ]

  return (
    <section className="space-y-4" aria-label="Risks and issues">
      <p className={`text-sm ${muted}`}>Guests see only the risks and issues shared here, with your summary and the current status.</p>
      <ErrorLine message={error} />
      {state.can_manage && (
        <div className={`${panel} p-4 space-y-3`}>
          <h2 className="text-sm font-semibold text-gray-900 dark:text-gray-100">{editing ? 'Edit the summary' : 'Share a risk or issue'}</h2>
          <div>
            <label htmlFor="pe-share-item" data-help="exempt" className="block text-sm font-medium mb-1">Risk or issue</label>
            {options.length
              ? <SelectField id="pe-share-item" options={options} value={choice} onChange={setChoice} disabled={Boolean(editing)} placeholder="Choose a risk or issue…" forceSearchable />
              : <p className={`text-sm ${muted}`}>Every risk and issue of this project is already shared, or there are none.</p>}
          </div>
          <div>
            <FieldLabelWithHelp helpKey={`${schema}.portal_shared_items.client_summary`} htmlFor="pe-share-summary" className="block text-sm font-medium mb-1" required>Summary for guests</FieldLabelWithHelp>
            <textarea id="pe-share-summary" rows={3} maxLength={500} className={inputClass} value={summary} onChange={(e) => setSummary(e.target.value)} />
            <p className={`text-xs ${muted}`}>{summary.length} / 500</p>
          </div>
          <div className="flex gap-2">
            <button type="button" className={primaryBtn} onClick={save}>{editing ? 'Save summary' : 'Share'}</button>
            {(editing || choice || summary) && <button type="button" className={secondaryBtn} onClick={reset}>Cancel</button>}
          </div>
        </div>
      )}
      <SimpleRecordList
        pageId={`${app}-portal-shared-items`}
        columns={columns}
        rows={state.shared}
        emptyText="Nothing shared yet."
        searchPlaceholder="Search shared risks and issues…"
        exportBaseName={`Shared risks and issues ${portal.portal_name}`}
      />
    </section>
  )
}
