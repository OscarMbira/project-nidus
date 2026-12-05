/**
 * v1361 D11 — Fill from file (Word/PDF/Excel) → proposed fields → confirm into form.
 */
import { useState } from 'react'
import { FileUp, Loader2, Sparkles } from 'lucide-react'
import { extractFieldsFromFile } from '@nidus/shared/services/fillFromFileService'
import FieldLabelWithHelp from '../FieldLabelWithHelp.jsx'

export default function FillFromFilePanel({
  documentFields = [],
  onApply,
  db,
  disabled = false,
  helpKey = 'register:migration_centre:fill_from_file',
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [proposal, setProposal] = useState(null)
  const [file, setFile] = useState(null)
  const [draft, setDraft] = useState({})

  const onPick = async (e) => {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    setFile(f)
    setBusy(true)
    setError('')
    setProposal(null)
    try {
      const result = await extractFieldsFromFile({ file: f, documentFields, db, useAi: true })
      setProposal(result)
      setDraft({ ...(result.proposed || {}) })
    } catch (err) {
      setError(err?.message || 'Could not read that file')
    } finally {
      setBusy(false)
    }
  }

  const apply = () => {
    onApply?.({ fields: draft, file, notes: proposal?.notes, source: proposal?.source })
    setProposal(null)
  }

  return (
    <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <FieldLabelWithHelp
          helpKey={helpKey}
          htmlFor="fill-from-file-input"
          className="text-sm font-medium text-gray-900 dark:text-gray-100"
        >
          Fill from file
        </FieldLabelWithHelp>
        <label className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-md text-sm font-medium cursor-pointer ${
          disabled || busy
            ? 'bg-gray-200 text-gray-500 dark:bg-gray-700 dark:text-gray-400'
            : 'bg-blue-600 text-white hover:bg-blue-700'
        }`}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileUp className="h-4 w-4" />}
          Upload Word / PDF / Excel
          <input
            id="fill-from-file-input"
            type="file"
            className="hidden"
            disabled={disabled || busy}
            accept=".docx,.pdf,.xlsx,.xls,.csv,.txt,.md,.json"
            onChange={onPick}
          />
        </label>
      </div>
      <p className="text-xs text-gray-600 dark:text-gray-300">
        AI proposes field values. Nothing is saved until you confirm. The original file can be kept as an attachment on save.
      </p>
      {error && (
        <p className="text-sm text-red-600 dark:text-red-400" role="alert">{error}</p>
      )}
      {proposal && (
        <div className="space-y-3 border-t border-gray-200 dark:border-gray-700 pt-3">
          <div className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-200">
            <Sparkles className="h-4 w-4" />
            Proposed fields ({proposal.source || 'local'}
            {proposal.confidence ? ` · ${proposal.confidence} confidence` : ''})
            {proposal.aiError ? ` · AI unavailable, used local extract` : ''}
          </div>
          <div className="max-h-64 overflow-y-auto space-y-2">
            {(documentFields || []).map((f) => {
              const key = f.key || f.field
              if (!(key in draft) && !proposal.proposed?.[key]) return null
              return (
                <div key={key}>
                  <label className="block text-xs font-medium text-gray-700 dark:text-gray-200 mb-1">
                    {f.label || key}
                    {proposal.notes?.[key] ? (
                      <span className="ml-2 font-normal text-gray-500 dark:text-gray-400">({proposal.notes[key]})</span>
                    ) : null}
                  </label>
                  <textarea
                    className="w-full rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100 text-sm px-2 py-1.5"
                    rows={3}
                    value={draft[key] ?? ''}
                    onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.value }))}
                  />
                </div>
              )
            })}
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={apply}
              className="px-3 py-1.5 rounded-md bg-blue-600 text-white text-sm font-medium hover:bg-blue-700"
            >
              Apply to form
            </button>
            <button
              type="button"
              onClick={() => setProposal(null)}
              className="px-3 py-1.5 rounded-md border border-gray-300 dark:border-gray-600 text-sm text-gray-800 dark:text-gray-100"
              data-help="exempt"
            >
              Discard
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
