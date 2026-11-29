import { useState, useEffect, useMemo } from 'react'
import { FIELD_TYPES } from '../utils/fieldTypeRegistry'
import { WORKFLOW_STATUS } from '../utils/customFieldConstants'
import FieldOptionsEditor from './FieldOptionsEditor'
import ValidationRuleBuilder from './ValidationRuleBuilder'
import FieldPreviewPanel from './FieldPreviewPanel'
import {
  upsertDefinition,
  replaceOptions,
  appendAudit,
} from '../api/customFieldsApi'
import { isOptionBackedType } from '../utils/fieldTypeRegistry'
import AuditDetailsPanel from '@nidus/ui/AuditDetailsPanel'
import AuditCard from '@nidus/ui/AuditCard'
import AuditField from '@nidus/ui/AuditField'
import AuditTimestampPair from '@nidus/ui/AuditTimestampPair'
import { humanizeAuditToken, resolveAuditUserLabels } from '@nidus/shared/utils/auditDisplayUtils'
import FieldHelpInputs, { pickFieldHelp } from '@nidus/ui/FieldHelpInputs'
import { isFieldHelpComplete } from '@nidus/shared/utils/fieldHelp'
import FieldLabelWithHelp from '@nidus/ui/FieldLabelWithHelp'

export default function CustomFieldAdminBuilder({
  platformDb,
  accountId,
  userInternalId,
  initial,
  onClose,
  onSaved,
}) {
  const [tab, setTab] = useState('basic')
  const [saving, setSaving] = useState(false)
  const [auditUserLabels, setAuditUserLabels] = useState({})

  useEffect(() => {
    if (tab !== 'audit' || !initial?.id) return
    (async () => {
      const labels = await resolveAuditUserLabels(platformDb, [initial.created_by, initial.updated_by])
      setAuditUserLabels(labels || {})
    })()
  }, [tab, initial, platformDb])
  const [form, setForm] = useState(() => ({
    field_code: initial?.field_code || '',
    label: initial?.label || '',
    description: initial?.description || '',
    field_type: initial?.field_type || 'text',
    workflow_status: initial?.workflow_status || WORKFLOW_STATUS.DRAFT,
    validation_rules: initial?.validation_rules || {},
    include_in_export: initial?.include_in_export !== false,
    is_sensitive: !!initial?.is_sensitive,
    display_sort_order: initial?.display_sort_order ?? 0,
    options: [],
    help: pickFieldHelp(initial || {}), // v1345 slice 1b: required help (CF-D1/CF-D2)
  }))
  const [helpErrors, setHelpErrors] = useState(false)

  const initialSyncKey = useMemo(
    () =>
      `${initial?.id || 'new'}:${JSON.stringify(initial?.options || [])}:${initial?.updated_at || ''}:${initial?.workflow_status || ''}`,
    [initial?.id, initial?.options, initial?.updated_at, initial?.workflow_status]
  )

  useEffect(() => {
    setForm({
      field_code: initial?.field_code || '',
      label: initial?.label || '',
      description: initial?.description || '',
      field_type: initial?.field_type || 'text',
      workflow_status: initial?.workflow_status || WORKFLOW_STATUS.DRAFT,
      validation_rules: initial?.validation_rules || {},
      include_in_export: initial?.include_in_export !== false,
      is_sensitive: !!initial?.is_sensitive,
      display_sort_order: initial?.display_sort_order ?? 0,
      help: pickFieldHelp(initial || {}),
      options: Array.isArray(initial?.options)
        ? initial.options.map((o, idx) => ({
            option_value: o.option_value,
            option_label: o.option_label ?? o.option_value,
            sort_order: o.sort_order ?? idx,
          }))
        : [],
    })
  }, [initialSyncKey])

  const draftPreview = {
    ...form,
    id: 'preview',
    options: form.options || [],
  }

  const save = async (asDraft = false) => {
    if (!form.field_code.trim() || !form.label.trim()) {
      window.alert('Code and label are required.')
      return
    }
    if (!isFieldHelpComplete(form.help)) {
      setHelpErrors(true)
      setTab('basic')
      return
    }
    setSaving(true)
    try {
      const workflow_status = asDraft ? WORKFLOW_STATUS.DRAFT : form.workflow_status
      const payload = {
        ...initial,
        account_id: accountId,
        field_code: form.field_code.trim(),
        label: form.label.trim(),
        description: form.description?.trim() || null,
        field_type: form.field_type,
        workflow_status,
        validation_rules: form.validation_rules,
        include_in_export: form.include_in_export,
        is_sensitive: form.is_sensitive,
        display_sort_order: Number(form.display_sort_order) || 0,
        help_purpose: form.help.help_purpose.trim(),
        help_example: form.help.help_example.trim(),
        help_format: form.help.help_format?.trim() || null,
      }
      const res = await upsertDefinition(platformDb, payload, userInternalId)
      if (!res.success) {
        window.alert(res.error || 'Save failed')
        return
      }
      const def = res.data
      if (isOptionBackedType(form.field_type)) {
        const optRes = await replaceOptions(platformDb, def.id, form.options || [], userInternalId)
        if (!optRes.success) {
          window.alert(optRes.error || 'Could not save options')
          return
        }
      }
      await appendAudit(platformDb, {
        accountId,
        userInternalId,
        action: initial?.id ? 'definition_update' : 'definition_create',
        table: 'custom_field_definitions',
        entityId: def.id,
        payload: { field_code: def.field_code, workflow_status: def.workflow_status },
      })
      onSaved?.(def)
      onClose?.()
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-y-auto">
      <div className="bg-white dark:bg-gray-900 rounded-xl shadow-xl max-w-3xl w-full max-h-[90vh] overflow-y-auto border border-gray-200 dark:border-gray-700">
        <div className="sticky top-0 bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-700 px-4 py-3 flex justify-between items-center">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white">
            {initial?.id ? 'Edit field' : 'New field'}
          </h2>
          <button type="button" className="text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="flex gap-1 px-4 pt-3 border-b border-gray-100 dark:border-gray-800">
          {['basic', 'validation', 'options', 'preview', 'audit'].map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={`px-3 py-2 text-sm capitalize rounded-t-lg ${
                tab === t ? 'bg-emerald-600 text-white' : 'text-gray-600 dark:text-gray-400'
              }`}
            >
              {t}
            </button>
          ))}
        </div>
        <div className="p-4 space-y-4">
          {tab === 'basic' && (
            <>
              <div className="block text-sm">
                <FieldLabelWithHelp helpKey="public.custom_field_definitions.field_code" htmlFor="fh-custom-field-definitions-field-code">Field code (unique)</FieldLabelWithHelp>
                <input id="fh-custom-field-definitions-field-code"
                  className="mt-1 w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm"
                  value={form.field_code}
                  disabled={!!initial?.id}
                  onChange={(e) => setForm((f) => ({ ...f, field_code: e.target.value }))}
                />
              </div>
              <div className="block text-sm">
                <FieldLabelWithHelp helpKey="public.custom_field_definitions.label" htmlFor="fh-custom-field-definitions-label">Label</FieldLabelWithHelp>
                <input id="fh-custom-field-definitions-label"
                  className="mt-1 w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm"
                  value={form.label}
                  onChange={(e) => setForm((f) => ({ ...f, label: e.target.value }))}
                />
              </div>
              <FieldHelpInputs
                idPrefix="cfd-help"
                value={form.help}
                onChange={(help) => setForm((f) => ({ ...f, help }))}
                showErrors={helpErrors}
              />
              <div className="block text-sm">
                <FieldLabelWithHelp helpKey="public.custom_field_definitions.description" htmlFor="fh-custom-field-definitions-description">Description</FieldLabelWithHelp>
                <textarea id="fh-custom-field-definitions-description"
                  className="mt-1 w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm"
                  rows={2}
                  value={form.description}
                  onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                />
              </div>
              <div className="block text-sm">
                <FieldLabelWithHelp helpKey="public.custom_field_definitions.field_type" htmlFor="fh-custom-field-definitions-field-type">Type</FieldLabelWithHelp>
                <select id="fh-custom-field-definitions-field-type"
                  className="mt-1 w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm"
                  value={form.field_type}
                  onChange={(e) => setForm((f) => ({ ...f, field_type: e.target.value }))}
                >
                  {FIELD_TYPES.map((ft) => (
                    <option key={ft} value={ft}>
                      {ft}
                    </option>
                  ))}
                </select>
              </div>
              <label data-help="exempt" className="inline-flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={form.include_in_export}
                  onChange={(e) => setForm((f) => ({ ...f, include_in_export: e.target.checked }))}
                />
                Include in exports
              </label>
              <label data-help="exempt" className="inline-flex items-center gap-2 text-sm ml-4">
                <input
                  type="checkbox"
                  checked={form.is_sensitive}
                  onChange={(e) => setForm((f) => ({ ...f, is_sensitive: e.target.checked }))}
                />
                Sensitive (mask when read-only)
              </label>
              <div className="block text-sm">
                <FieldLabelWithHelp helpKey="public.custom_field_definitions.workflow_status" htmlFor="fh-custom-field-definitions-workflow-status">Workflow status</FieldLabelWithHelp>
                <select id="fh-custom-field-definitions-workflow-status"
                  className="mt-1 w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm"
                  value={form.workflow_status}
                  onChange={(e) => setForm((f) => ({ ...f, workflow_status: e.target.value }))}
                >
                  {Object.values(WORKFLOW_STATUS).map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}
          {tab === 'validation' && (
            <ValidationRuleBuilder
              rules={form.validation_rules}
              onChange={(rules) => setForm((f) => ({ ...f, validation_rules: rules }))}
            />
          )}
          {tab === 'options' &&
            (isOptionBackedType(form.field_type) ? (
              <FieldOptionsEditor
                options={form.options}
                onChange={(opts) => setForm((f) => ({ ...f, options: opts }))}
              />
            ) : (
              <p className="text-sm text-gray-500 dark:text-gray-400">Options apply to dropdown / multi-select types only.</p>
            ))}
          {tab === 'preview' && <FieldPreviewPanel draft={draftPreview} />}
          {tab === 'audit' && (
            !initial?.id ? (
              <p className="text-sm text-gray-500 dark:text-gray-400">Audit details appear after this field is saved.</p>
            ) : (
              <AuditDetailsPanel description="Who created or changed this field definition, and how it is classified.">
                <AuditCard title="Identity" description="How this field is labelled and tracked.">
                  <AuditField label="Field code" value={initial.field_code} />
                  <AuditField label="Label" value={initial.label} />
                </AuditCard>
                <AuditCard title="Classification" description="How this field behaves.">
                  <AuditField label="Type" value={initial.field_type} />
                  <AuditField label="Workflow status" value={humanizeAuditToken(initial.workflow_status)} />
                </AuditCard>
                <AuditCard title="Record history" description="When this field was created and last changed.">
                  <AuditField label="Created by" value={initial.created_by ? auditUserLabels[initial.created_by] || null : null} />
                  <AuditTimestampPair dateLabel="Created at" value={initial.created_at} />
                  <AuditField label="Updated by" value={initial.updated_by ? auditUserLabels[initial.updated_by] || null : null} />
                  <AuditTimestampPair dateLabel="Last updated" value={initial.updated_at} />
                </AuditCard>
              </AuditDetailsPanel>
            )
          )}
        </div>
        <div className="sticky bottom-0 bg-gray-50 dark:bg-gray-800 border-t border-gray-200 dark:border-gray-700 px-4 py-3 flex flex-wrap gap-2 justify-end">
          <button type="button" className="px-4 py-2 rounded-lg border border-gray-300 dark:border-gray-600 text-sm" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="px-4 py-2 rounded-lg bg-gray-200 dark:bg-gray-700 text-sm font-medium"
            disabled={saving}
            onClick={() => save(true)}
          >
            Save draft
          </button>
          <button
            type="button"
            className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium disabled:opacity-50"
            disabled={saving}
            onClick={() => save(false)}
          >
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  )
}
