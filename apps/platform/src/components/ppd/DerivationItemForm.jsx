/**
 * Derivation Item Form Component
 * Form for adding/editing derivation items
 */

import { useState, useEffect } from 'react'
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import FieldLabelWithHelp from '@nidus/ui/FieldLabelWithHelp'
import { X, Save } from 'lucide-react'
import { addDerivation, updateDerivation } from '../../services/ppdDerivationsService'
import { supabase } from '../../services/supabaseClient'
import DetailAuditTabList from '@nidus/ui/DetailAuditTabList'
import AuditDetailsPanel from '@nidus/ui/AuditDetailsPanel'
import AuditCard from '@nidus/ui/AuditCard'
import AuditField from '@nidus/ui/AuditField'
import AuditTimestampPair from '@nidus/ui/AuditTimestampPair'
import { humanizeAuditToken, resolveAuditUserLabels } from '@nidus/shared/utils/auditDisplayUtils'

function DerivationItemFormBody({ ppdId, derivation = null, mode = 'create', projectId, onSave, onCancel }) {
  const [formData, setFormData] = useState({
    derivation_type: 'project_mandate',
    derivation_title: '',
    derivation_description: '',
    derivation_reference: '',
    mandate_id: null,
    linked_document_id: null,
    display_order: 0
  })
  const [mandates, setMandates] = useState([])
  const [saving, setSaving] = useState(false)
  const [errors, setErrors] = useState({})
  const [formTab, setFormTab] = useState('details')
  const [auditUserLabels, setAuditUserLabels] = useState({})

  useEffect(() => {
    if (formTab !== 'audit' || !derivation) return
    let cancelled = false
    ;(async () => {
      const labels = await resolveAuditUserLabels(supabase, [derivation.created_by, derivation.updated_by])
      if (!cancelled) setAuditUserLabels(labels || {})
    })()
    return () => { cancelled = true }
  }, [formTab, derivation])

  useEffect(() => {
    if (derivation) {
      setFormData({
        derivation_type: derivation.derivation_type || 'project_mandate',
        derivation_title: derivation.derivation_title || '',
        derivation_description: derivation.derivation_description || '',
        derivation_reference: derivation.derivation_reference || '',
        mandate_id: derivation.mandate_id || null,
        linked_document_id: derivation.linked_document_id || null,
        display_order: derivation.display_order || 0
      })
    }
    loadMandates()
  }, [derivation, projectId])

  const loadMandates = async () => {
    try {
      const { data } = await supabase
        .from('project_mandates')
        .select('id, mandate_title, mandate_reference')
        .eq('project_id', projectId)
        .eq('is_deleted', false)
        .order('created_at', { ascending: false })

      setMandates(data || [])
    } catch (error) {
      console.error('Error loading mandates:', error)
    }
  }

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target
    setFormData(prev => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value
    }))
    // Clear error when field is changed
    if (errors[name]) {
      setErrors(prev => {
        const newErrors = { ...prev }
        delete newErrors[name]
        return newErrors
      })
    }
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setErrors({})

    // Validation
    if (!formData.derivation_title.trim()) {
      setErrors({ derivation_title: 'Derivation title is required' })
      return
    }

    setSaving(true)
    try {
      let result
      if (mode === 'create') {
        result = await addDerivation(ppdId, formData)
      } else {
        result = await updateDerivation(derivation.id, formData)
      }

      if (result.success) {
        if (onSave) {
          onSave(result.data)
        }
      } else {
        alert('Error saving derivation: ' + result.error)
      }
    } catch (error) {
      console.error('Error saving derivation:', error)
      alert('Error saving derivation: ' + error.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-6">
      <div className="flex items-center justify-between mb-6">
        <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
          {mode === 'create' ? 'Add Derivation' : 'Edit Derivation'}
        </h3>
        {onCancel && (
          <button
            onClick={onCancel}
            className="text-gray-500 dark:text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <DetailAuditTabList activeTab={formTab} onChange={setFormTab} />

        {formTab === 'audit' && (
          !derivation?.id ? (
            <p className="text-sm text-gray-500 dark:text-gray-400">Audit details appear after this derivation is saved.</p>
          ) : (
            <AuditDetailsPanel description="Who created or changed this derivation, and how it is classified.">
              <AuditCard title="Identity" description="How this derivation is labelled and tracked.">
                <AuditField label="Title" value={formData.derivation_title || derivation.derivation_title} />
                <AuditField label="Type" value={humanizeAuditToken(derivation.derivation_type)} />
                <AuditField label="Reference" value={derivation.derivation_reference} />
              </AuditCard>
              <AuditCard title="Classification" description="Where this derivation sits.">
                <AuditField label="Linked mandate" value={mandates.find((m) => m.id === (formData.mandate_id || derivation.mandate_id))?.mandate_title} />
              </AuditCard>
              <AuditCard title="Record history" description="When this derivation was created and last changed.">
                <AuditField label="Created by" value={derivation.created_by ? auditUserLabels[derivation.created_by] || null : null} />
                <AuditTimestampPair dateLabel="Created at" value={derivation.created_at} />
                <AuditField label="Updated by" value={derivation.updated_by ? auditUserLabels[derivation.updated_by] || null : null} />
                <AuditTimestampPair dateLabel="Last updated" value={derivation.updated_at} />
              </AuditCard>
            </AuditDetailsPanel>
          )
        )}

        {formTab === 'details' && (
        <>
        <div>
          <FieldLabelWithHelp helpKey="public.ppd_derivations.derivation_type" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1" required>
            Derivation Type <span className="text-red-500">*</span>
          </FieldLabelWithHelp>
          <select
            name="derivation_type"
            value={formData.derivation_type}
            onChange={handleChange}
            required
            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
          >
            <option value="project_mandate">Project Mandate</option>
            <option value="existing_product">Existing Product</option>
            <option value="design_specification">Design Specification</option>
            <option value="feasibility_report">Feasibility Report</option>
            <option value="requirements_document">Requirements Document</option>
            <option value="standard">Standard</option>
            <option value="regulation">Regulation</option>
            <option value="other">Other</option>
          </select>
        </div>

        <div>
          <FieldLabelWithHelp helpKey="public.ppd_derivations.derivation_title" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1" required>
            Derivation Title <span className="text-red-500">*</span>
          </FieldLabelWithHelp>
          <input
            type="text"
            name="derivation_title"
            value={formData.derivation_title}
            onChange={handleChange}
            required
            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
            placeholder="Enter derivation title"
          />
          {errors.derivation_title && (
            <p className="mt-1 text-sm text-red-600">{errors.derivation_title}</p>
          )}
        </div>

        <div>
          <FieldLabelWithHelp helpKey="public.ppd_derivations.derivation_description" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
            Derivation Description
          </FieldLabelWithHelp>
          <textarea
            name="derivation_description"
            value={formData.derivation_description}
            onChange={handleChange}
            rows={4}
            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
            placeholder="Describe the derivation source..."
          />
        </div>

        <div>
          <FieldLabelWithHelp helpKey="public.ppd_derivations.derivation_reference" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
            Derivation Reference
          </FieldLabelWithHelp>
          <input
            type="text"
            name="derivation_reference"
            value={formData.derivation_reference}
            onChange={handleChange}
            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
            placeholder="External document reference (e.g., DOC-2026-001)"
          />
        </div>

        {formData.derivation_type === 'project_mandate' && mandates.length > 0 && (
          <div>
            <FieldLabelWithHelp helpKey="public.ppd_derivations.mandate_id" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1" listOptions={false}>
              Link to Project Mandate
            </FieldLabelWithHelp>
            <select
              name="mandate_id"
              value={formData.mandate_id || ''}
              onChange={handleChange}
              className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
            >
              <option value="">None</option>
              {mandates.map(mandate => (
                <option key={mandate.id} value={mandate.id}>
                  {mandate.mandate_title} ({mandate.mandate_reference})
                </option>
              ))}
            </select>
          </div>
        )}
        </>
        )}

        <div className="flex items-center justify-end gap-4 pt-4 border-t border-gray-200 dark:border-gray-700">
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="px-4 py-2 text-gray-700 dark:text-gray-300 border border-gray-300 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700"
            >
              Cancel
            </button>
          )}
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 flex items-center gap-2"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Saving...' : mode === 'create' ? 'Add Derivation' : 'Save Changes'}
          </button>
        </div>
      </form>
    </div>
  )
}

// v1345 slice 4: field help for this component (public.ppd_derivations.<column>). It carries its own scope,
// so every page that renders it shows the help.
const HELP_KEYS = [
  'derivation_type', 'derivation_title', 'derivation_description', 'derivation_reference', 'mandate_id',
].map((name) => `public.ppd_derivations.${name}`)

export default function DerivationItemForm(props) {
  return (
    <FieldHelpScope helpKeys={HELP_KEYS}>
      <DerivationItemFormBody {...props} />
    </FieldHelpScope>
  )
}
