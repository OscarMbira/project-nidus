import { useState, useEffect } from 'react'
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import FieldLabelWithHelp from '@nidus/ui/FieldLabelWithHelp'
import DetailAuditTabList from '@nidus/ui/DetailAuditTabList'
import AuditDetailsPanel from '@nidus/ui/AuditDetailsPanel'
import AuditCard from '@nidus/ui/AuditCard'
import AuditField from '@nidus/ui/AuditField'
import AuditTimestampPair from '@nidus/ui/AuditTimestampPair'

function WBSNodeFormBody({ initial, parentId, onSubmit, onCancel }) {
  const [wbs_code, setWbsCode] = useState('')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [level_num, setLevelNum] = useState(1)
  const [sort_order, setSortOrder] = useState(0)
  const [formTab, setFormTab] = useState('details')

  useEffect(() => {
    if (initial) {
      setWbsCode(initial.wbs_code || '')
      setTitle(initial.title || '')
      setDescription(initial.description || '')
      setLevelNum(initial.level_num || 1)
      setSortOrder(initial.sort_order || 0)
    } else {
      setWbsCode('')
      setTitle('')
      setDescription('')
      setLevelNum(1)
      setSortOrder(0)
    }
  }, [initial])

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div className="w-full max-w-lg rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-6 shadow-xl">
        <h3 className="mb-4 text-lg font-semibold text-gray-900 dark:text-white">{initial ? 'Edit WBS node' : 'New WBS node'}</h3>
        <DetailAuditTabList activeTab={formTab} onChange={setFormTab} />
        {formTab === 'audit' ? (
          <div className="py-3">
            {!initial ? (
              <p className="text-sm text-gray-600 dark:text-gray-400">Audit details appear after this WBS node is saved.</p>
            ) : (
              <AuditDetailsPanel description="When this WBS node was created and last changed.">
                <AuditCard title="Identity" description="How this node is labelled and tracked.">
                  <AuditField label="WBS code" value={initial.wbs_code} />
                  <AuditField label="Title" value={initial.title} />
                </AuditCard>
                <AuditCard title="Record history" description="When this node was created and last changed.">
                  <AuditTimestampPair dateLabel="Created at" value={initial.created_at} />
                  <AuditTimestampPair dateLabel="Last updated" value={initial.updated_at} />
                </AuditCard>
              </AuditDetailsPanel>
            )}
          </div>
        ) : (
        <div className="space-y-3">
          <div>
            <FieldLabelWithHelp helpKey="public.wbs_nodes.wbs_code" className="mb-1 block text-xs text-gray-500 dark:text-gray-400">WBS code</FieldLabelWithHelp>
            <input value={wbs_code} onChange={(e) => setWbsCode(e.target.value)} className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-gray-900 dark:text-white" />
          </div>
          <div>
            <FieldLabelWithHelp helpKey="public.wbs_nodes.title" className="mb-1 block text-xs text-gray-500 dark:text-gray-400" required>Title *</FieldLabelWithHelp>
            <input value={title} onChange={(e) => setTitle(e.target.value)} className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-gray-900 dark:text-white" required />
          </div>
          <div>
            <FieldLabelWithHelp helpKey="public.wbs_nodes.description" className="mb-1 block text-xs text-gray-500 dark:text-gray-400">Description</FieldLabelWithHelp>
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-gray-900 dark:text-white" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <FieldLabelWithHelp helpKey="public.wbs_nodes.level_num" className="mb-1 block text-xs text-gray-500 dark:text-gray-400">Level</FieldLabelWithHelp>
              <input type="number" min={1} max={20} value={level_num} onChange={(e) => setLevelNum(Number(e.target.value))} className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-gray-900 dark:text-white" />
            </div>
            <div>
              <FieldLabelWithHelp helpKey="public.wbs_nodes.sort_order" className="mb-1 block text-xs text-gray-500 dark:text-gray-400">Sort order</FieldLabelWithHelp>
              <input type="number" value={sort_order} onChange={(e) => setSortOrder(Number(e.target.value))} className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-gray-900 dark:text-white" />
            </div>
          </div>
        </div>
        )}
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" onClick={onCancel} className="rounded-lg border border-gray-300 dark:border-gray-600 px-4 py-2 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800">
            Cancel
          </button>
          <button
            type="button"
            disabled={!title.trim()}
            onClick={() =>
              onSubmit({
                id: initial?.id,
                parent_id: initial?.parent_id ?? parentId ?? null,
                wbs_code,
                title: title.trim(),
                description,
                level_num,
                sort_order,
              })
            }
            className="rounded-lg bg-emerald-700 px-4 py-2 font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            Save
          </button>
        </div>
      </div>
    </div>
  )
}

// v1345 slice 4: field help for this component (public.wbs_nodes.<column>). It carries its own scope,
// so every page that renders it shows the help.
const HELP_KEYS = [
  'wbs_code', 'title', 'description', 'level_num', 'sort_order',
].map((name) => `public.wbs_nodes.${name}`)

export default function WBSNodeForm(props) {
  return (
    <FieldHelpScope helpKeys={HELP_KEYS}>
      <WBSNodeFormBody {...props} />
    </FieldHelpScope>
  )
}
