import { useEffect, useState } from 'react'
import FieldLabelWithHelp from '@nidus/ui/FieldLabelWithHelp'
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import { X } from 'lucide-react'
import toast from 'react-hot-toast'
import * as delayApi from '../../services/delayService'
import * as simDelayApi from '../../services/sim/simDelayService'
import { DELAY_CATEGORIES, DELAY_SEVERITIES, TEMPLATE_STATUSES } from '@nidus/shared/constants/delayConstants'
import { platformDb } from '@nidus/supabase'
import DetailAuditTabList from '@nidus/ui/DetailAuditTabList'
import AuditDetailsPanel from '@nidus/ui/AuditDetailsPanel'
import AuditCard from '@nidus/ui/AuditCard'
import AuditField from '@nidus/ui/AuditField'
import AuditTimestampPair from '@nidus/ui/AuditTimestampPair'
import { humanizeAuditToken, resolveAuditUserLabels } from '@nidus/shared/utils/auditDisplayUtils'

function DelayTemplateFormBody({ open, onClose, onSaved, initial, accountId, userId, isSim, canEdit, variant = 'modal' }) {
  const [form, setForm] = useState({})
  const [saving, setSaving] = useState(false)
  const [done, setDone] = useState(null)
  const [step, setStep] = useState(0)
  const [formTab, setFormTab] = useState('details')
  const [auditUserLabels, setAuditUserLabels] = useState({})

  const svc = isSim ? simDelayApi : delayApi

  useEffect(() => {
    if (open) {
      setDone(null)
      setStep(0)
      setFormTab('details')
      setForm(
        initial || {
          name: '',
          delay_category: 'other',
          default_severity: 'medium',
          tags: [],
          status: 'draft',
          is_draft: false,
        }
      )
    }
  }, [open, initial])

  useEffect(() => {
    if (formTab !== 'audit' || !form?.id) return
    ;(async () => {
      const labels = await resolveAuditUserLabels(platformDb, [form.created_by])
      setAuditUserLabels(labels)
    })()
  }, [formTab, form?.id, form?.created_by])

  if (!open) return null

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }))

  async function save(asDraft) {
    if (!canEdit) return
    if (!accountId || !form.name?.trim()) {
      toast.error('Name is required')
      return
    }
    setSaving(true)
    try {
      const payload = {
        organisation_id: accountId,
        name: form.name,
        delay_category: form.delay_category,
        delay_cause: form.delay_cause,
        responsible_party: form.responsible_party,
        default_severity: form.default_severity,
        resolution_plan_template: form.resolution_plan_template,
        tags: Array.isArray(form.tags) ? form.tags : (form.tags || '').split(',').map((s) => s.trim()).filter(Boolean),
        status: asDraft ? 'draft' : (form.status || 'active'),
        is_draft: !!asDraft,
        draft_expires_at: form.draft_expires_at,
        created_by: form.id ? undefined : userId,
      }
      let res
      if (form.id) res = await svc.updateDelayTemplate(form.id, payload)
      else res = await svc.createDelayTemplate(payload)
      setDone(res.name)
      toast.success(`Saved template ${res.name}`)
      onSaved?.(res)
    } catch (e) {
      toast.error(e?.message || 'Save failed')
    } finally {
      setSaving(false)
    }
  }

  const panel = (
      <div
        className={`w-full overflow-y-auto rounded-xl border border-slate-600 bg-slate-900 text-slate-100 ${
          variant === 'page' ? 'max-w-4xl' : 'max-w-lg max-h-[90vh]'
        }`}
      >
        <div className="flex justify-between items-center px-4 py-3 border-b border-gray-200 dark:border-slate-700">
          <h2 className="text-lg font-semibold">{form.id ? 'Edit template' : 'New template'}</h2>
          <button type="button" onClick={onClose} className="p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-slate-800" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="px-4 pt-2">
          <DetailAuditTabList activeTab={formTab} onChange={setFormTab} />
        </div>

        {formTab === 'audit' && (
          <div className="px-4 py-4">
            {!form.id ? (
              <p className="text-sm text-gray-600 dark:text-slate-400">Audit details appear after this template is saved.</p>
            ) : (
              <AuditDetailsPanel description="Who created or changed this delay template, and how it is classified.">
                <AuditCard title="Identity" description="How this template is labelled and tracked.">
                  <AuditField label="Name" value={form.name} />
                  <AuditField label="Status" value={humanizeAuditToken(form.status)} />
                </AuditCard>
                <AuditCard title="Classification" description="How this template is categorised.">
                  <AuditField label="Category" value={humanizeAuditToken(form.delay_category)} />
                  <AuditField label="Default severity" value={humanizeAuditToken(form.default_severity)} />
                </AuditCard>
                <AuditCard title="Record history" description="When this template was created and last changed.">
                  <AuditField label="Created by" value={form.created_by ? auditUserLabels[form.created_by] || null : null} />
                  <AuditTimestampPair dateLabel="Created at" value={form.created_at} />
                  <AuditTimestampPair dateLabel="Last updated" value={form.updated_at} />
                </AuditCard>
              </AuditDetailsPanel>
            )}
          </div>
        )}

        {formTab === 'details' && (
        <>
        <div className="px-4 py-2 flex gap-2">
          <button type="button" className={`text-xs px-2 py-1 rounded ${step === 0 ? 'bg-blue-600' : 'bg-white dark:bg-slate-800'}`} onClick={() => setStep(0)}>1. Info</button>
          <button type="button" className={`text-xs px-2 py-1 rounded ${step === 1 ? 'bg-blue-600' : 'bg-white dark:bg-slate-800'}`} onClick={() => setStep(1)}>2. Content</button>
        </div>
        {done && (
          <div className="mx-4 mb-2 rounded bg-emerald-100 dark:bg-emerald-900/40 border border-emerald-700/50 px-3 py-2 text-sm">
            Saved template <strong>{done}</strong>
          </div>
        )}
        <div className="px-4 pb-4 space-y-3">
          {step === 0 && (
            <>
              <FieldLabelWithHelp helpKey="sim.delay_templates.name" className="block text-sm">
                Name *
                <input className="mt-1 w-full rounded bg-white dark:bg-slate-800 border border-gray-300 dark:border-slate-600 px-3 py-2" value={form.name || ''} disabled={!canEdit} onChange={(e) => set('name', e.target.value)} />
              </FieldLabelWithHelp>
              <FieldLabelWithHelp helpKey="sim.delay_templates.delay_category" className="block text-sm">
                Category
                <select className="mt-1 w-full rounded bg-white dark:bg-slate-800 border border-gray-300 dark:border-slate-600 px-3 py-2" value={form.delay_category || 'other'} disabled={!canEdit} onChange={(e) => set('delay_category', e.target.value)}>
                  {DELAY_CATEGORIES.map((c) => (
                    <option key={c.value} value={c.value}>{c.label}</option>
                  ))}
                </select>
              </FieldLabelWithHelp>
              <FieldLabelWithHelp helpKey="sim.delay_templates.default_severity" className="block text-sm">
                Default severity
                <select className="mt-1 w-full rounded bg-white dark:bg-slate-800 border border-gray-300 dark:border-slate-600 px-3 py-2" value={form.default_severity || 'medium'} disabled={!canEdit} onChange={(e) => set('default_severity', e.target.value)}>
                  {DELAY_SEVERITIES.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </FieldLabelWithHelp>
              <FieldLabelWithHelp helpKey="sim.delay_templates.tags" className="block text-sm">
                Tags (comma-separated)
                <input className="mt-1 w-full rounded bg-white dark:bg-slate-800 border border-gray-300 dark:border-slate-600 px-3 py-2" value={Array.isArray(form.tags) ? form.tags.join(', ') : form.tags || ''} disabled={!canEdit} onChange={(e) => set('tags', e.target.value)} />
              </FieldLabelWithHelp>
              <FieldLabelWithHelp helpKey="sim.delay_templates.status" className="block text-sm">
                Status
                <select className="mt-1 w-full rounded bg-white dark:bg-slate-800 border border-gray-300 dark:border-slate-600 px-3 py-2" value={form.status || 'draft'} disabled={!canEdit} onChange={(e) => set('status', e.target.value)}>
                  {TEMPLATE_STATUSES.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </FieldLabelWithHelp>
            </>
          )}
          {step === 1 && (
            <>
              <FieldLabelWithHelp helpKey="sim.delay_templates.delay_cause" className="block text-sm">
                Typical delay cause
                <textarea className="mt-1 w-full rounded bg-white dark:bg-slate-800 border border-gray-300 dark:border-slate-600 px-3 py-2" rows={3} value={form.delay_cause || ''} disabled={!canEdit} onChange={(e) => set('delay_cause', e.target.value)} />
              </FieldLabelWithHelp>
              <FieldLabelWithHelp helpKey="sim.delay_templates.responsible_party" className="block text-sm">
                Responsible party (typical)
                <input className="mt-1 w-full rounded bg-white dark:bg-slate-800 border border-gray-300 dark:border-slate-600 px-3 py-2" value={form.responsible_party || ''} disabled={!canEdit} onChange={(e) => set('responsible_party', e.target.value)} />
              </FieldLabelWithHelp>
              <FieldLabelWithHelp helpKey="sim.delay_templates.resolution_plan_template" className="block text-sm">
                Resolution plan template
                <textarea className="mt-1 w-full rounded bg-white dark:bg-slate-800 border border-gray-300 dark:border-slate-600 px-3 py-2" rows={4} value={form.resolution_plan_template || ''} disabled={!canEdit} onChange={(e) => set('resolution_plan_template', e.target.value)} />
              </FieldLabelWithHelp>
            </>
          )}
          {canEdit && (
            <div className="flex gap-2 pt-2">
              <button type="button" disabled={saving} onClick={() => save(true)} className="px-3 py-2 rounded-lg bg-gray-100 dark:bg-slate-700 text-sm">Save draft</button>
              <button type="button" disabled={saving} onClick={() => save(false)} className="px-3 py-2 rounded-lg bg-blue-600 text-sm font-medium">{saving ? 'Saving…' : 'Save'}</button>
            </div>
          )}
        </div>
        </>
        )}
      </div>
  )

  if (variant === 'page') {
    return <div className="mt-6">{panel}</div>
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      {panel}
    </div>
  )
}

// v1345 slice 4 Simulator parity: field help (sim.* keys aliased to the Platform help).
const HELP_KEYS = [
  'sim.delay_templates.name',
  'sim.delay_templates.delay_category',
  'sim.delay_templates.default_severity',
  'sim.delay_templates.tags',
  'sim.delay_templates.status',
  'sim.delay_templates.delay_cause',
  'sim.delay_templates.responsible_party',
  'sim.delay_templates.resolution_plan_template',
]

export default function DelayTemplateForm(props) {
  return (
    <FieldHelpScope helpKeys={HELP_KEYS}>
      <DelayTemplateFormBody {...props} />
    </FieldHelpScope>
  )
}
