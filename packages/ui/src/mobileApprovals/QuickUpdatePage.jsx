/**
 * v1370 — Quick update from the phone (M8, M9).
 * Platform /platform/phone-approvals/update · Simulator /simulator/phone-approvals/update (?projectId=code|id)
 *   Status       RAG + short note → a status update on the project (no draft: two fields, rule 37 exemption)
 *   Issue / risk title + short description → Platform: saved on the hold queue and finished later on the full form
 *                (rule 37); Simulator: saved on the practice register (practice risks / issues have no hold queue)
 */
import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import { useUnsavedChangesGuard } from '@nidus/shared/context/UnsavedChangesContext'
import { useSuccessModal } from '@nidus/shared/hooks/useSuccessModal'
import { useModuleAccess } from '@nidus/shared/hooks/useModuleAccess.js'
import * as api from '@nidus/shared/mobileApprovals/mobileApprovalsService.js'
import { RAG_OPTIONS } from '@nidus/shared/mobileApprovals/approvalLinks.js'
import FieldLabelWithHelp from '../FieldLabelWithHelp.jsx'
import DetailAuditTabList from '../DetailAuditTabList.jsx'
import ProjectPicker, { useMyProjects } from './ProjectPicker.jsx'
import { BackButton, ErrorLine, MODULE_CODE, ModuleOff, PageTitle, inputClass, muted, panel, primaryBtn, useHelpSchema } from './common.jsx'

const NOTE_MAX = 1000
const TITLE_MAX = 200
const DESC_MAX = 2000

export default function QuickUpdatePage() {
  const { db, app } = useAppConfig()
  const sim = app === 'simulator'
  const navigate = useNavigate()
  const schema = useHelpSchema()
  const statusTable = sim ? 'practice_project_status_updates' : 'project_status_updates'
  const access = useModuleAccess(MODULE_CODE)
  const { projects, chosen, choose, error: projectError, loading: projectsLoading } = useMyProjects(access.available)
  const { showSuccess, modal } = useSuccessModal()
  const [tab, setTab] = useState('status')
  const [rag, setRag] = useState('')
  const [note, setNote] = useState('')
  const [kind, setKind] = useState('issue')
  const [title, setTitle] = useState('')
  const [desc, setDesc] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useUnsavedChangesGuard(!busy && (note.trim() !== '' || title.trim() !== '' || desc.trim() !== ''))

  const helpKeys = useMemo(() => [
    `${schema}.${statusTable}.project_id`, `${schema}.${statusTable}.rag`, `${schema}.${statusTable}.note`,
    `${schema}.mobile_approvals_quick_capture.kind`, `${schema}.mobile_approvals_quick_capture.title`,
    `${schema}.mobile_approvals_quick_capture.description`,
  ], [schema, statusTable])

  const saveStatus = async (e) => {
    e.preventDefault()
    setError('')
    if (!chosen) { setError('Choose a project.'); return }
    if (!rag) { setError('Choose Green, Amber or Red.'); return }
    if (!note.trim()) { setError('Write a short note.'); return }
    setBusy(true)
    try {
      const res = await api.createStatusUpdate(db, chosen.id, rag, note.trim())
      setRag('')
      setNote('')
      showSuccess({ recordId: res?.status_reference, operation: 'created', message: `Status update saved on ${chosen.code || chosen.name}. It starts the next highlight report.` })
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const saveDraft = async (e) => {
    e.preventDefault()
    setError('')
    if (!chosen) { setError('Choose a project.'); return }
    if (!title.trim()) { setError('Give it a short title.'); return }
    setBusy(true)
    try {
      const res = await api.createQuickDraft(db, chosen.id, kind, title.trim(), desc.trim())
      setTitle('')
      setDesc('')
      const label = kind === 'risk' ? 'Risk' : 'Issue'
      showSuccess({
        recordId: res?.title || title.trim(),
        subject: res?.saved_on === 'register' ? `Practice ${label.toLowerCase()}` : `${label} on hold`,
        operation: 'created',
        message: res?.saved_on === 'register'
          ? `Saved on the practice ${label.toLowerCase()} register. Add the rest of its details there.`
          : `Saved on hold. Finish it on the full form from ${label}s on hold.`,
        onOk: res?.route ? () => navigate(res.route) : undefined,
        okLabel: res?.route ? (res?.saved_on === 'register' ? `Open practice ${label.toLowerCase()}s` : `Open ${label.toLowerCase()}s on hold`) : undefined,
      })
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="text-gray-900 dark:text-gray-100 px-4 py-6">
      <div className="max-w-xl mx-auto space-y-4">
        <BackButton />
        <PageTitle title="Quick update" subtitle="A status update, or a quick issue or risk to finish later." />
        {!access.loading && !access.available && <ModuleOff />}
        <ErrorLine message={error || projectError} />
        {access.available && (
          <FieldHelpScope helpKeys={helpKeys} formKey="mobile-approvals-quick-update">
            <div className={`${panel} p-4 space-y-4`}>
              <div>
                <FieldLabelWithHelp helpKey={`${schema}.${statusTable}.project_id`} htmlFor="ma-project" listOptions={false} required className="block text-sm font-medium mb-1">
                  Project
                </FieldLabelWithHelp>
                {projectsLoading ? <p className={`text-sm ${muted}`}>Loading…</p> : (
                  projects?.length
                    ? <ProjectPicker projects={projects} value={chosen?.id} onChange={choose} disabled={busy} />
                    : <p className={`text-sm ${muted}`}>You are not on any project you can update.</p>
                )}
              </div>
              <DetailAuditTabList
                tabs={[{ value: 'status', label: 'Status' }, { value: 'issue', label: 'Issue / risk' }]}
                activeTab={tab}
                onChange={setTab}
                ariaLabel="Kind of update"
              />
              {tab === 'status' && (
                <form className="space-y-3" onSubmit={saveStatus} noValidate>
                  <fieldset>
                    <legend className="text-sm font-medium mb-1">
                      <FieldLabelWithHelp as="span" helpKey={`${schema}.${statusTable}.rag`} control="select" required>How is it going?</FieldLabelWithHelp>
                    </legend>
                    <div className="flex flex-wrap gap-2">
                      {RAG_OPTIONS.map((o) => (
                        <label key={o.value} data-help="exempt" className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm cursor-pointer ${rag === o.value ? 'border-blue-600 bg-blue-50 dark:bg-blue-900/30' : 'border-gray-300 dark:border-gray-600'}`}>
                          <input type="radio" name="ma-rag" value={o.value} checked={rag === o.value} onChange={() => setRag(o.value)} />
                          {o.label}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  <div>
                    <FieldLabelWithHelp helpKey={`${schema}.${statusTable}.note`} htmlFor="ma-note" control="textarea" required maxLength={NOTE_MAX} className="block text-sm font-medium mb-1">Note</FieldLabelWithHelp>
                    <textarea id="ma-note" rows={4} maxLength={NOTE_MAX} className={inputClass} value={note} onChange={(e) => setNote(e.target.value)} />
                    <p className={`text-xs ${muted}`}>{note.trim().length}/{NOTE_MAX}</p>
                  </div>
                  <button type="submit" className={primaryBtn} disabled={busy || !chosen}>Save status update</button>
                </form>
              )}
              {tab === 'issue' && (
                <form className="space-y-3" onSubmit={saveDraft} noValidate>
                  <div>
                    <FieldLabelWithHelp helpKey={`${schema}.mobile_approvals_quick_capture.kind`} htmlFor="ma-kind" control="select" required className="block text-sm font-medium mb-1">Kind</FieldLabelWithHelp>
                    <select id="ma-kind" className={inputClass} value={kind} onChange={(e) => setKind(e.target.value)}>
                      <option value="issue">Issue</option>
                      <option value="risk">Risk</option>
                    </select>
                  </div>
                  <div>
                    <FieldLabelWithHelp helpKey={`${schema}.mobile_approvals_quick_capture.title`} htmlFor="ma-title" required maxLength={TITLE_MAX} className="block text-sm font-medium mb-1">Title</FieldLabelWithHelp>
                    <input id="ma-title" maxLength={TITLE_MAX} className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} />
                  </div>
                  <div>
                    <FieldLabelWithHelp helpKey={`${schema}.mobile_approvals_quick_capture.description`} htmlFor="ma-desc" control="textarea" maxLength={DESC_MAX} className="block text-sm font-medium mb-1">Short description</FieldLabelWithHelp>
                    <textarea id="ma-desc" rows={4} maxLength={DESC_MAX} className={inputClass} value={desc} onChange={(e) => setDesc(e.target.value)} />
                  </div>
                  <p className={`text-xs ${muted}`}>
                    {sim
                      ? 'It is saved on the practice register with just these details; add the rest there.'
                      : 'It is saved on hold, not on the register yet. Finish it on the full form from '}
                    {!sim && <Link className="underline" to={`/platform/${kind}s/on-hold`}>{kind === 'risk' ? 'Risks' : 'Issues'} on hold</Link>}
                  </p>
                  <button type="submit" className={primaryBtn} disabled={busy || !chosen}>{sim ? 'Save' : 'Save on hold'}</button>
                </form>
              )}
            </div>
          </FieldHelpScope>
        )}
      </div>
      {modal}
    </div>
  )
}
