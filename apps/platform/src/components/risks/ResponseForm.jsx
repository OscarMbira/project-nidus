/**
 * Response Form Component
 * Add/edit response action for a risk
 */

import { useState, useEffect } from 'react'
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import FieldLabelWithHelp from '@nidus/ui/FieldLabelWithHelp'
import { X, Save } from 'lucide-react'
import { platformDb } from '@nidus/supabase'
import { createResponse, updateResponse } from '../../services/riskResponseService'
import { SmartAmountInput } from '@nidus/ui/SmartAmountInput'
import DetailAuditTabList from '@nidus/ui/DetailAuditTabList'
import AuditDetailsPanel from '@nidus/ui/AuditDetailsPanel'
import AuditCard from '@nidus/ui/AuditCard'
import AuditField from '@nidus/ui/AuditField'
import AuditTimestampPair from '@nidus/ui/AuditTimestampPair'
import { humanizeAuditToken, resolveAuditUserLabels } from '@nidus/shared/utils/auditDisplayUtils'
import RegionalDateInput from '@nidus/ui/RegionalDateInput'

function ResponseFormBody({ riskId, response, onSave, onCancel }) {
  const [formData, setFormData] = useState({
    action_description: '',
    action_type: 'preventive',
    assigned_to_id: '',
    target_date: '',
    estimated_cost: '',
    status: 'planned'
  })
  const [teamMembers, setTeamMembers] = useState([])
  const [saving, setSaving] = useState(false)
  const [errors, setErrors] = useState({})
  const [formTab, setFormTab] = useState('details')
  const [auditUserLabels, setAuditUserLabels] = useState({})

  useEffect(() => {
    if (formTab !== 'audit' || !response) return
    let cancelled = false
    ;(async () => {
      const labels = await resolveAuditUserLabels(platformDb, [
        response.created_by,
        response.updated_by,
        response.assigned_to_id,
      ])
      if (!cancelled) setAuditUserLabels(labels || {})
    })()
    return () => { cancelled = true }
  }, [formTab, response])

  useEffect(() => {
    fetchTeamMembers()
    if (response) {
      setFormData({
        action_description: response.action_description || '',
        action_type: response.action_type || 'preventive',
        assigned_to_id: response.assigned_to_id || '',
        target_date: response.target_date ? response.target_date.split('T')[0] : '',
        estimated_cost: response.estimated_cost?.toString() || '',
        status: response.status || 'planned'
      })
    }
  }, [response, riskId])

  const fetchTeamMembers = async () => {
    try {
      // Get project from risk
      const { data: riskData } = await platformDb
        .from('risks')
        .select('project_id')
        .eq('id', riskId)
        .single()

      if (!riskData) return

      const { data, error } = await platformDb
        .from('user_projects')
        .select(`
          user:users!user_projects_user_id_fkey(
            id,
            full_name,
            email
          )
        `)
        .eq('project_id', riskData.project_id)
        .eq('is_deleted', false)

      if (error) throw error

      const members = (data || [])
        .map(up => up.user)
        .filter(u => u)

      setTeamMembers(members)
    } catch (error) {
      console.error('Error fetching team members:', error)
    }
  }

  const handleChange = (field, value) => {
    setFormData(prev => ({ ...prev, [field]: value }))
    if (errors[field]) {
      setErrors(prev => ({ ...prev, [field]: null }))
    }
  }

  const handleSubmit = async (e) => {
    e.preventDefault()

    // Validate
    const newErrors = {}
    if (!formData.action_description || formData.action_description.trim().length < 20) {
      newErrors.action_description = 'Action description must be at least 20 characters'
    }

    setErrors(newErrors)
    if (Object.keys(newErrors).length > 0) {
      return
    }

    setSaving(true)
    try {
      const submitData = {
        ...formData,
        risk_id: riskId,
        assigned_to_id: formData.assigned_to_id || null,
        target_date: formData.target_date || null,
        estimated_cost: formData.estimated_cost ? parseFloat(formData.estimated_cost) : null
      }

      let result
      if (response) {
        result = await updateResponse(response.id, submitData)
      } else {
        result = await createResponse(submitData)
      }

      if (result.success) {
        onSave()
      } else {
        alert('Error: ' + (result.error || 'Failed to save response'))
      }
    } catch (error) {
      console.error('Error saving response:', error)
      alert('Error: ' + error.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
      <div className="bg-white dark:bg-gray-800 rounded-lg shadow-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
        <div className="sticky top-0 bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700 px-6 py-4 flex items-center justify-between">
          <h2 className="text-2xl font-bold text-gray-900 dark:text-white">
            {response ? 'Edit Response Action' : 'Add Response Action'}
          </h2>
          <button
            onClick={onCancel}
            className="text-gray-500 dark:text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
          >
            <X className="h-6 w-6" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-6">
          <DetailAuditTabList activeTab={formTab} onChange={setFormTab} />

          {formTab === 'audit' && (
            !response?.id ? (
              <p className="text-sm text-gray-500 dark:text-gray-400">Audit details appear after this response is saved.</p>
            ) : (
              <AuditDetailsPanel description="Who created or changed this response action, and how it is classified.">
                <AuditCard title="Identity" description="How this response action is labelled and tracked.">
                  <AuditField label="Action type" value={humanizeAuditToken(formData.action_type || response.action_type)} />
                  <AuditField label="Status" value={humanizeAuditToken(formData.status || response.status)} />
                </AuditCard>
                <AuditCard title="Classification" description="Where this response action sits.">
                  <AuditField
                    label="Assigned to"
                    value={
                      formData.assigned_to_id || response.assigned_to_id
                        ? auditUserLabels[formData.assigned_to_id || response.assigned_to_id] || null
                        : null
                    }
                  />
                  <AuditTimestampPair dateLabel="Target date" value={response.target_date || formData.target_date} />
                  <AuditField label="Estimated cost" value={response.estimated_cost != null ? String(response.estimated_cost) : null} />
                </AuditCard>
                <AuditCard title="Record history" description="When this response action was created and last changed.">
                  <AuditField label="Created by" value={response.created_by ? auditUserLabels[response.created_by] || null : null} />
                  <AuditTimestampPair dateLabel="Created at" value={response.created_at} />
                  <AuditField label="Updated by" value={response.updated_by ? auditUserLabels[response.updated_by] || null : null} />
                  <AuditTimestampPair dateLabel="Last updated" value={response.updated_at} />
                </AuditCard>
              </AuditDetailsPanel>
            )
          )}

          {formTab === 'details' && (
          <>
          <div>
            <FieldLabelWithHelp helpKey="public.risk_responses.action_description" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2" required>
              Action Description * <span className="text-xs text-gray-500 dark:text-gray-400">(Min 20 characters)</span>
            </FieldLabelWithHelp>
            <textarea
              value={formData.action_description}
              onChange={(e) => handleChange('action_description', e.target.value)}
              rows={4}
              className={`w-full px-3 py-2 border rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white ${
                errors.action_description ? 'border-red-500' : 'border-gray-300 dark:border-gray-600'
              }`}
              placeholder="Describe the response action to be taken..."
            />
            {errors.action_description && <p className="text-sm text-red-600 mt-1">{errors.action_description}</p>}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <FieldLabelWithHelp helpKey="public.risk_responses.action_type" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2" required>
                Action Type *
              </FieldLabelWithHelp>
              <select
                value={formData.action_type}
                onChange={(e) => handleChange('action_type', e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
              >
                <option value="preventive">Preventive - Prevent risk from occurring</option>
                <option value="corrective">Corrective - Correct issue if it occurs</option>
                <option value="contingency">Contingency - Contingency plan action</option>
                <option value="fallback">Fallback - Fallback plan action</option>
              </select>
            </div>

            <div>
              <FieldLabelWithHelp helpKey="public.risk_responses.status" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Status
              </FieldLabelWithHelp>
              <select
                value={formData.status}
                onChange={(e) => handleChange('status', e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
              >
                <option value="planned">Planned</option>
                <option value="in_progress">In Progress</option>
                <option value="completed">Completed</option>
                <option value="cancelled">Cancelled</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <FieldLabelWithHelp helpKey="public.risk_responses.assigned_to_id" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2" listOptions={false}>
                Assigned To
              </FieldLabelWithHelp>
              <select
                value={formData.assigned_to_id}
                onChange={(e) => handleChange('assigned_to_id', e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
              >
                <option value="">Unassigned</option>
                {teamMembers.map(member => (
                  <option key={member.id} value={member.id}>
                    {member.full_name || member.email}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <FieldLabelWithHelp helpKey="public.risk_responses.target_date" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Target Date
              </FieldLabelWithHelp>
              <RegionalDateInput eventStyle
                value={formData.target_date}
                onChange={(e) => handleChange('target_date', e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
              />
            </div>
          </div>

          <div>
            <FieldLabelWithHelp helpKey="public.risk_responses.estimated_cost" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2" isAmount>
              Estimated Cost ($)
            </FieldLabelWithHelp>
            <SmartAmountInput
              value={formData.estimated_cost ? parseFloat(formData.estimated_cost) : null}
              onChange={(value) => handleChange('estimated_cost', value)}
              placeholder="Enter cost (e.g., 5k, 50k)"
              min={0}
              showShorthandHelper
            />
          </div>
          </>
          )}

          <div className="flex justify-end gap-3 pt-4 border-t border-gray-200 dark:border-gray-700">
            <button
              type="button"
              onClick={onCancel}
              className="px-4 py-2 border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg flex items-center gap-2 disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              {saving ? 'Saving...' : response ? 'Update' : 'Create'} Response
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

// v1345 slice 4: field help for this component (public.risk_responses.<column>). It carries its own scope,
// so every page that renders it shows the help.
const HELP_KEYS = [
  'action_description', 'action_type', 'status', 'assigned_to_id', 'target_date', 'estimated_cost',
].map((name) => `public.risk_responses.${name}`)

export default function ResponseForm(props) {
  return (
    <FieldHelpScope helpKeys={HELP_KEYS}>
      <ResponseFormBody {...props} />
    </FieldHelpScope>
  )
}
