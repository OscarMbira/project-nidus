/**
 * v1373 — invite many learners at once (T15, rules 26 / 71): download a template (CSV, Excel or JSON, each with its
 * legend), upload it or paste a list, check every row on the server, then confirm. Nothing is sent until Confirm.
 * /simulator/practice-training-team/invite?team=<id>
 */
import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { useUnsavedChangesGuard } from '@nidus/shared/context/UnsavedChangesContext'
import { useSuccessModal } from '@nidus/shared/hooks/useSuccessModal'
import * as api from '@nidus/shared/simTraining/trainingService.js'
import { BackButton, ErrorLine, MiniTable, PageTitle, Section, inputClass, muted, primaryBtn, secondaryBtn, smallBtn } from './common.jsx'

export default function BulkInvitePage() {
  const { db } = useAppConfig()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const teamId = params.get('team')
  const { showSuccess, modal } = useSuccessModal()
  const [rows, setRows] = useState([])
  const [pasted, setPasted] = useState('')
  const [check, setCheck] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { confirmDiscard } = useUnsavedChangesGuard(rows.length > 0 && !busy, 'The learners you loaded are not invited yet.')

  const take = (list) => {
    setCheck(null)
    setError('')
    if (list.length > api.MAX_BULK_ROWS) { setError(api.REASON_TEXT.too_many_rows); return }
    setRows(list)
  }

  const onFile = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      take(await api.readBulkFile(file))
    } catch {
      setError('This file could not be read. Use one of the templates.')
    }
  }

  const send = async (apply) => {
    setBusy(true)
    setError('')
    try {
      const res = await api.inviteBulk(db, teamId, rows, apply)
      if (apply && res.applied) {
        setRows([])
        setCheck(null)
        showSuccess({ recordId: `${res.invited} learners`, operation: 'created', message: 'The invitations are sent. Each one uses a seat until you revoke it.', onOk: () => navigate(api.teamPath('seats'), { replace: true }) })
      } else {
        setCheck(res)
      }
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const cancel = () => {
    const go = () => navigate(-1)
    if (rows.length) confirmDiscard(go)
    else go()
  }

  const checked = check?.rows || []
  const problems = check?.problems ?? 0

  return (
    <div className="text-gray-900 dark:text-gray-100 px-4 py-6">
      <div className="max-w-4xl mx-auto space-y-4">
        <BackButton label="Back to training team" />
        <PageTitle title="Invite many learners" subtitle="Step 1: load the list · Step 2: check · Step 3: confirm" />
        <ErrorLine message={error} />

        <Section title="1. Load the list">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className={muted}>Template:</span>
            <button type="button" className={smallBtn} onClick={() => api.downloadBulkTemplate('xlsx')}>Excel</button>
            <button type="button" className={smallBtn} onClick={() => api.downloadBulkTemplate('csv')}>CSV</button>
            <button type="button" className={smallBtn} onClick={() => api.downloadBulkTemplate('json')}>JSON</button>
          </div>
          <p className={`text-xs ${muted}`}>Each template explains its columns: email (required), name, and cohorts (names or references separated by ;).</p>
          <label data-help="exempt" className="block text-sm font-medium" htmlFor="bi-file">Upload the filled-in file</label>
          <input id="bi-file" type="file" accept=".csv,.xlsx,.xls,.json,.txt" onChange={onFile} className="block text-sm text-gray-700 dark:text-gray-300" />
          <label data-help="exempt" className="block text-sm font-medium" htmlFor="bi-paste">Or paste one learner per line: email, name, cohort; cohort</label>
          <textarea id="bi-paste" rows={4} className={inputClass} value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder={'learner.one@company.example, Trainee Analyst, Spring intake'} />
          <button type="button" className={secondaryBtn} disabled={!pasted.trim()} onClick={() => take(api.parsePastedLearners(pasted))}>Use pasted list</button>
          {rows.length > 0 && <p className="text-sm">{rows.length} learners loaded.</p>}
        </Section>

        <Section title="2. Check">
          <button type="button" className={secondaryBtn} disabled={busy || !rows.length} onClick={() => send(false)}>{busy && !check ? 'Checking…' : 'Check the list'}</button>
          {check && (
            <>
              <p className={`text-sm ${problems ? 'text-red-600 dark:text-red-400' : 'text-green-700 dark:text-green-300'}`}>
                {problems ? `${problems} of ${checked.length} rows have problems. Fix them in your file and load it again.` : `All ${checked.length} rows are fine. ${check.seats_left_after} seats will be left.`}
              </p>
              <MiniTable
                headers={['Row', 'Email', 'Name', 'Problem']}
                rows={checked.map((r) => [
                  String(r.row), r.email || '—', r.name || '—',
                  r.problem ? `${api.reasonText(r.problem)}${r.unknown_cohorts ? ` (${r.unknown_cohorts.join(', ')})` : ''}` : 'OK',
                ])}
              />
            </>
          )}
        </Section>

        <Section title="3. Confirm">
          <div className="flex gap-2">
            <button type="button" className={primaryBtn} disabled={busy || !check || problems > 0 || !checked.length} onClick={() => send(true)}>Send {checked.length || ''} invitations</button>
            <button type="button" className={secondaryBtn} disabled={busy} onClick={cancel}>Cancel</button>
          </div>
        </Section>
      </div>
      {modal}
    </div>
  )
}
