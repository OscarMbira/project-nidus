/**
 * v1374 — Simulator practice ledger (A10): what the learner's practice invoices look like in a ledger. The learner
 * records a client payment, adds a ledger contact (to practise the "several contacts" choice) and posts project spend,
 * then uses Refresh now to read payments and spend back into their practice project.
 */
import { useState } from 'react'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import { useSuccessModal } from '@nidus/shared/hooks/useSuccessModal'
import { useRegionalFormatSettings } from '@nidus/shared/hooks/useRegionalFormatSettings'
import { formatRegionalCurrency, formatRegionalDate } from '@nidus/shared/utils/formatRegionalSettings'
import * as api from '@nidus/shared/accounting/accountingService.js'
import SimpleRecordList from '../SimpleRecordList'
import SelectField from '../SelectField.jsx'
import FieldLabelWithHelp from '../FieldLabelWithHelp.jsx'
import RegionalDateInput from '../RegionalDateInput.jsx'
import SmartAmountInput from '../SmartAmountInput.jsx'
import RowActionButton from '../RowActionButton.jsx'
import { useConfirmDialog } from '../ConfirmDialog.jsx'
import { ErrorLine, inputClass, muted, panel, primaryBtn, secondaryBtn, smallBtn, useAccountingLoad } from './common.jsx'

const today = () => new Date().toISOString().slice(0, 10)
const help = (table, col) => `sim.${table}.${col}`
const HELP_KEYS = [
  help('ae_practice_contacts', 'name'),
  ...['amount', 'paid_on', 'reference'].map((c) => help('ae_practice_payments', c)),
  ...['tracking_code', 'account_name', 'spent_on', 'amount', 'description'].map((c) => help('ae_practice_spend', c)),
]

export default function PracticeLedgerTab({ onChanged }) {
  const { db } = useAppConfig()
  const settings = useRegionalFormatSettings()
  const money = (v, c) => formatRegionalCurrency(v, { ...(settings || {}), currency_code: c || 'USD' })
  const date = (v) => formatRegionalDate(v, settings) || '—'
  const { data, error, loading, reload } = useAccountingLoad((d) => api.getPractice(d), [])
  const [pay, setPay] = useState(null)
  const [contact, setContact] = useState('')
  const [spend, setSpend] = useState({ trackingCode: '', account: '', date: today(), amount: '', description: '' })
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')
  const { showSuccess, modal } = useSuccessModal()
  const { confirm, dialog } = useConfirmDialog()

  async function act(fn) {
    setBusy(true); setActionError('')
    try { await fn(); reload(); onChanged?.() } catch (e) { setActionError(e.message) } finally { setBusy(false) }
  }
  const savePayment = () => act(async () => {
    const res = await api.payPractice(db, pay.id, pay.amount, pay.date, pay.reference)
    setPay(null)
    showSuccess({ recordId: res.reference, operation: 'created', message: 'The payment is in the practice ledger. Use Refresh now to read it into the invoice.' })
  })
  const addContact = () => act(async () => {
    await api.addPracticeContact(db, contact)
    showSuccess({ recordId: contact.trim(), operation: 'created', message: 'The ledger contact has been added.' })
    setContact('')
  })
  const addSpend = () => act(async () => {
    await api.addPracticeSpend(db, spend)
    setSpend({ ...spend, amount: '', description: '' })
    showSuccess({ recordId: spend.trackingCode, operation: 'created', message: 'The spend is in the practice ledger. Use Refresh now to read it into Actual costs.' })
  })
  const removeSpend = async (s) => {
    const ok = await confirm({ title: 'Remove this spend?', message: 'It is removed from the practice ledger; the next read removes it from Actual costs.', confirmLabel: 'Remove', danger: true })
    if (ok) act(async () => { await api.removePracticeSpend(db, s.id); showSuccess({ recordId: s.tracking_code, operation: 'deleted', message: 'The spend has been removed.' }) })
  }
  const refresh = () => act(async () => {
    const res = await api.refreshNow(db, data.connection_id)
    showSuccess({ recordId: 'Practice ledger', operation: 'updated', message: `${res.payments_added ?? 0} payment(s) and ${res.spend_saved ?? 0} spend line(s) read.` })
  })

  if (loading && !data) return <p className={`text-sm ${muted}`}>Loading…</p>
  if (error) return <ErrorLine message={error} />
  const tracking = data?.tracking || []
  const accounts = data?.cost_accounts || []
  return (
    <FieldHelpScope helpKeys={HELP_KEYS} formKey="accounting-practice">
      <div className="space-y-6">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={secondaryBtn} disabled={busy} onClick={refresh}>Refresh now</button>
          <span className={`text-sm ${muted}`}>Reads payments and spend from the practice ledger, as the live ledgers do every few hours.</span>
        </div>
        <ErrorLine message={actionError} />

        <section className="space-y-2">
          <h2 className="text-base font-semibold text-gray-900 dark:text-white">Documents in the practice ledger</h2>
          <SimpleRecordList
            pageId="accounting-practice-documents"
            rows={data?.documents || []}
            emptyText="Nothing yet. Issue a practice invoice and it arrives here."
            searchPlaceholder="Search documents"
            exportBaseName="practice-ledger-documents"
            columns={[
              { key: 'number', label: 'Ledger number', primary: true, render: (d) => <span className="font-mono text-blue-600 dark:text-blue-400">{d.number}</span> },
              { key: 'reference', label: 'Nidus record' },
              { key: 'kind', label: 'Type', render: (d) => api.RECORD_KINDS[d.kind] || d.kind },
              { key: 'contact', label: 'Contact' },
              { key: 'date', label: 'Date', render: (d) => date(d.date), sortValue: (d) => d.date },
              { key: 'total', label: 'Total', render: (d) => money(d.total, d.currency), sortValue: (d) => Number(d.total) },
              { key: 'paid', label: 'Paid', render: (d) => money(d.paid, d.currency), sortValue: (d) => Number(d.paid) },
              {
                key: 'pay', label: 'Payment',
                render: (d) => (d.kind === 'invoice' && Number(d.paid) < Number(d.total)
                  ? <button type="button" className={smallBtn} onClick={() => setPay({ id: d.id, number: d.number, amount: Number(d.total) - Number(d.paid), date: today(), reference: '' })}>Record payment</button>
                  : '—'),
              },
            ]}
          />
          {pay && (
            <div className={`${panel} p-4 space-y-3 max-w-xl`}>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white">Payment against {pay.number}</h3>
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <FieldLabelWithHelp helpKey={help('ae_practice_payments', 'amount')} htmlFor="ae-p-amount" className="block text-sm font-medium mb-1" required isAmount>Amount</FieldLabelWithHelp>
                  <SmartAmountInput id="ae-p-amount" value={pay.amount} onChange={(n) => setPay({ ...pay, amount: n ?? '' })} className={inputClass} />
                </div>
                <div>
                  <FieldLabelWithHelp helpKey={help('ae_practice_payments', 'paid_on')} htmlFor="ae-p-date" className="block text-sm font-medium mb-1" required>Paid on</FieldLabelWithHelp>
                  <RegionalDateInput id="ae-p-date" value={pay.date} onChange={(v) => setPay({ ...pay, date: v })} className={inputClass} required />
                </div>
              </div>
              <div>
                <FieldLabelWithHelp helpKey={help('ae_practice_payments', 'reference')} htmlFor="ae-p-ref" className="block text-sm font-medium mb-1">Bank reference</FieldLabelWithHelp>
                <input id="ae-p-ref" className={inputClass} maxLength={200} value={pay.reference} onChange={(e) => setPay({ ...pay, reference: e.target.value })} />
              </div>
              <div className="flex gap-2">
                <button type="button" className={primaryBtn} disabled={busy || !(Number(pay.amount) > 0)} onClick={savePayment}>Record payment</button>
                <button type="button" className={secondaryBtn} onClick={() => setPay(null)}>Cancel</button>
              </div>
            </div>
          )}
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold text-gray-900 dark:text-white">Project spend in the practice ledger</h2>
          <div className={`${panel} p-4 space-y-3 max-w-3xl`}>
            {tracking.length === 0 && <p className={`text-sm ${muted}`}>Set a tracking code on a practice project (Project billing › Ledger) first.</p>}
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <FieldLabelWithHelp helpKey={help('ae_practice_spend', 'tracking_code')} htmlFor="ae-s-track" className="block text-sm font-medium mb-1" required>Tracking code</FieldLabelWithHelp>
                <SelectField id="ae-s-track" options={[{ value: '', label: 'Choose' }, ...tracking.map((t) => ({ value: t.code, label: t.name }))]} value={spend.trackingCode} onChange={(v) => setSpend({ ...spend, trackingCode: v })} />
              </div>
              <div>
                <FieldLabelWithHelp helpKey={help('ae_practice_spend', 'account_name')} htmlFor="ae-s-acc" className="block text-sm font-medium mb-1" required>Cost account</FieldLabelWithHelp>
                <SelectField id="ae-s-acc" options={[{ value: '', label: 'Choose' }, ...accounts.map((a) => ({ value: a, label: a }))]} value={spend.account} onChange={(v) => setSpend({ ...spend, account: v })} />
              </div>
              <div>
                <FieldLabelWithHelp helpKey={help('ae_practice_spend', 'spent_on')} htmlFor="ae-s-date" className="block text-sm font-medium mb-1" required>Date</FieldLabelWithHelp>
                <RegionalDateInput id="ae-s-date" value={spend.date} onChange={(v) => setSpend({ ...spend, date: v })} className={inputClass} required />
              </div>
              <div>
                <FieldLabelWithHelp helpKey={help('ae_practice_spend', 'amount')} htmlFor="ae-s-amount" className="block text-sm font-medium mb-1" required isAmount>Amount</FieldLabelWithHelp>
                <SmartAmountInput id="ae-s-amount" value={spend.amount} onChange={(n) => setSpend({ ...spend, amount: n ?? '' })} className={inputClass} />
              </div>
            </div>
            <div>
              <FieldLabelWithHelp helpKey={help('ae_practice_spend', 'description')} htmlFor="ae-s-desc" className="block text-sm font-medium mb-1">Description</FieldLabelWithHelp>
              <input id="ae-s-desc" className={inputClass} maxLength={500} value={spend.description} onChange={(e) => setSpend({ ...spend, description: e.target.value })} />
            </div>
            <button type="button" className={primaryBtn} disabled={busy || !spend.trackingCode || !spend.account || !(Number(spend.amount) > 0)} onClick={addSpend}>Post spend</button>
          </div>
          <SimpleRecordList
            pageId="accounting-practice-spend"
            rows={data?.spend || []}
            emptyText="No spend posted yet."
            searchPlaceholder="Search spend"
            exportBaseName="practice-ledger-spend"
            columns={[
              { key: 'tracking_code', label: 'Tracking code', primary: true },
              { key: 'account_name', label: 'Account' },
              { key: 'spent_on', label: 'Date', render: (s) => date(s.spent_on), sortValue: (s) => s.spent_on },
              { key: 'amount', label: 'Amount', render: (s) => money(s.amount), sortValue: (s) => Number(s.amount) },
              { key: 'description', label: 'Description' },
              { key: 'remove', label: 'Actions', render: (s) => <RowActionButton variant="delete" label="Remove spend" onClick={() => removeSpend(s)} /> },
            ]}
          />
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold text-gray-900 dark:text-white">Ledger contacts</h2>
          <p className={`text-sm ${muted}`}>Add a contact with the same name as a client to practise choosing the right ledger contact.</p>
          <div className="flex flex-wrap items-end gap-2 max-w-xl">
            <div className="flex-1 min-w-[12rem]">
              <FieldLabelWithHelp helpKey={help('ae_practice_contacts', 'name')} htmlFor="ae-ct-name" className="block text-sm font-medium mb-1" required>Contact name</FieldLabelWithHelp>
              <input id="ae-ct-name" className={inputClass} maxLength={200} value={contact} onChange={(e) => setContact(e.target.value)} />
            </div>
            <button type="button" className={primaryBtn} disabled={busy || !contact.trim()} onClick={addContact}>Add contact</button>
          </div>
          <SimpleRecordList
            pageId="accounting-practice-contacts"
            rows={data?.contacts || []}
            emptyText="No contacts yet. Sending an invoice adds its client."
            searchPlaceholder="Search contacts"
            exportBaseName="practice-ledger-contacts"
            columns={[
              { key: 'name', label: 'Contact', primary: true },
              { key: 'created_at', label: 'Added', render: (c) => date(c.created_at), sortValue: (c) => c.created_at },
            ]}
          />
        </section>
        {dialog}
        {modal}
      </div>
    </FieldHelpScope>
  )
}
