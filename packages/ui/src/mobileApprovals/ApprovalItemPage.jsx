/**
 * v1370 — one approval on the phone (M2, M12, M14; rule 53).
 * Platform /platform/phone-approvals/:type/:ref · Simulator /simulator/phone-approvals/:type/:ref
 * Shows the summary and key facts, "Open full record", a required justification and Approve / Reject. Someone who
 * is not the approver is told it is not for them and sees nothing of the record (M12).
 */
import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import { useUnsavedChangesGuard } from '@nidus/shared/context/UnsavedChangesContext'
import { useSuccessModal } from '@nidus/shared/hooks/useSuccessModal'
import { useModuleAccess } from '@nidus/shared/hooks/useModuleAccess.js'
import * as api from '@nidus/shared/mobileApprovals/mobileApprovalsService.js'
import { approvalsBase, fullRecordPath } from '@nidus/shared/mobileApprovals/approvalLinks.js'
import FieldLabelWithHelp from '../FieldLabelWithHelp.jsx'
import { useConfirmDialog } from '../ConfirmDialog.jsx'
import {
  BackButton, ErrorLine, MODULE_CODE, ModuleOff, formatWhen, inputClass, muted, panel, primaryBtn, secondaryBtn, useHelpSchema,
} from './common.jsx'

const MAX_JUSTIFICATION = 2000

export const NOT_FOR_YOU_TEXT = 'This approval is not for you. Only its approver can see and decide it.'

function Facts({ item }) {
  const rows = [
    { label: 'Type', value: item.type_label },
    { label: 'Reference', value: item.item_ref },
    { label: 'Project', value: [item.project_code, item.project_name].filter(Boolean).join(' — ') },
    { label: 'Requested by', value: item.requester_name },
    { label: 'Waiting since', value: `${formatWhen(item.requested_at)} (${item.days_waiting ?? 0} days)` },
    ...((item.facts || []).filter((f) => f && f.value != null && String(f.value).trim() !== '')),
  ]
  return (
    <table className="w-full text-sm">
      <caption className="sr-only">Key facts</caption>
      <thead>
        <tr className="text-left text-xs uppercase text-gray-500 dark:text-gray-400">
          <th scope="col" className="py-1 pr-3 font-medium">Detail</th>
          <th scope="col" className="py-1 font-medium">Value</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
        {rows.map((r) => (
          <tr key={r.label}>
            <th scope="row" className="py-2 pr-3 align-top font-medium text-gray-600 dark:text-gray-300 whitespace-nowrap">{r.label}</th>
            <td className="py-2 text-gray-900 dark:text-gray-100 whitespace-pre-line break-words">{String(r.value)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export default function ApprovalItemPage() {
  const { type, ref } = useParams()
  const { db, app } = useAppConfig()
  const navigate = useNavigate()
  const schema = useHelpSchema()
  const access = useModuleAccess(MODULE_CODE)
  const { showSuccess, modal } = useSuccessModal()
  const { confirm, dialog } = useConfirmDialog()
  const [item, setItem] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const base = approvalsBase(app)
  useUnsavedChangesGuard(note.trim() !== '' && !saving)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setItem(await api.getItem(db, type, ref))
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }, [db, type, ref])

  useEffect(() => {
    if (!access.available || !db) return undefined
    let cancelled = false
    Promise.resolve().then(() => { if (!cancelled) load() })
    return () => { cancelled = true }
  }, [access.available, db, load])

  const trimmed = note.trim()
  const canDecide = item?.status === 'waiting' && trimmed.length > 0 && trimmed.length <= MAX_JUSTIFICATION && !saving

  const decideNow = async (decision) => {
    if (!canDecide) return
    const word = decision === 'approve' ? 'Approve' : 'Reject'
    const ok = await confirm({
      title: `${word} ${item.type_label.toLowerCase()} ${item.item_ref}?`,
      message: `Your justification is recorded with the decision:\n\n${trimmed}`,
      confirmLabel: word,
      danger: decision === 'reject',
    })
    if (!ok) return
    setSaving(true)
    setError('')
    try {
      const res = await api.decide(db, type, ref, decision, trimmed)
      setNote('')
      showSuccess({
        recordId: res?.item_ref || item.item_ref,
        operation: 'updated',
        message: `${res?.type_label || item.type_label} ${res?.decision || (decision === 'approve' ? 'approved' : 'rejected')}. The requester is told.`,
        onOk: () => navigate(base),
      })
    } catch (e) {
      setError(e.message)
    } finally {
      setSaving(false)
    }
  }

  const fullPath = item?.status === 'waiting' ? fullRecordPath(app, item) : null

  return (
    <div className="text-gray-900 dark:text-gray-100 px-4 py-6">
      <div className="max-w-2xl mx-auto space-y-4">
        <BackButton label="Back to Phone approvals" />
        {!access.loading && !access.available && <ModuleOff />}
        <ErrorLine message={error} />
        {access.available && loading && <p className={`text-sm ${muted}`}>Loading…</p>}
        {access.available && !loading && item?.status === 'not_for_you' && (
          <div className={`${panel} p-6 text-sm`} role="status">{NOT_FOR_YOU_TEXT}</div>
        )}
        {access.available && !loading && item?.status === 'not_waiting' && (
          <div className={`${panel} p-6 text-sm space-y-3`} role="status">
            <p>This {String(item.type_label || 'approval').toLowerCase()} is no longer waiting for a decision.</p>
            <Link to={base} className={secondaryBtn}>See what is waiting for you</Link>
          </div>
        )}
        {access.available && !loading && item?.status === 'module_off' && <ModuleOff />}
        {access.available && !loading && item?.status === 'waiting' && (
          <>
            <div>
              <p className={`text-xs uppercase tracking-wide ${muted}`}>{item.type_label} · {item.item_ref}</p>
              <h1 className="text-xl font-semibold text-gray-900 dark:text-white break-words">{item.title}</h1>
            </div>
            <section className={`${panel} p-4`} aria-label="Summary">
              <Facts item={item} />
              {fullPath && (
                <div className="mt-3">
                  <Link to={fullPath} className={secondaryBtn}>Open full record</Link>
                </div>
              )}
            </section>
            <FieldHelpScope helpKeys={[`${schema}.mobile_approvals_decisions.justification`]} formKey="mobile-approvals-decide">
              <section className={`${panel} p-4 space-y-3`} aria-label="Decision">
                <div>
                  <FieldLabelWithHelp
                    helpKey={`${schema}.mobile_approvals_decisions.justification`}
                    htmlFor="ma-justification"
                    control="textarea"
                    required
                    maxLength={MAX_JUSTIFICATION}
                    className="block text-sm font-medium mb-1"
                  >
                    Justification
                  </FieldLabelWithHelp>
                  <textarea
                    id="ma-justification"
                    rows={4}
                    maxLength={MAX_JUSTIFICATION}
                    className={inputClass}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    aria-describedby="ma-justification-hint"
                  />
                  <p id="ma-justification-hint" className={`text-xs ${muted}`}>
                    Required for Approve and Reject. {trimmed.length}/{MAX_JUSTIFICATION}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={primaryBtn} disabled={!canDecide} onClick={() => decideNow('approve')}>Approve</button>
                  <button
                    type="button"
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-red-600 text-white text-sm font-medium hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed"
                    disabled={!canDecide}
                    onClick={() => decideNow('reject')}
                  >
                    Reject
                  </button>
                </div>
              </section>
            </FieldHelpScope>
          </>
        )}
      </div>
      {dialog}
      {modal}
    </div>
  )
}
