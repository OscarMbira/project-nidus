import { useState, useEffect, useMemo } from 'react'
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import FieldLabelWithHelp from '@nidus/ui/FieldLabelWithHelp'
import { supabase } from '../services/supabaseClient'
import { format } from 'date-fns'
import { X, Save, User, Calendar, AlertTriangle, TrendingUp } from 'lucide-react'
import { HoldButton } from './shared-app/HoldButton'
import FormSurface from '@nidus/ui/FormSurface'
import { useUnsavedChangesGuard } from '@nidus/shared/context/UnsavedChangesContext'
import { useSuccessModal } from '@nidus/shared/hooks/useSuccessModal'
import DetailAuditTabList from '@nidus/ui/DetailAuditTabList'
import AuditDetailsPanel from '@nidus/ui/AuditDetailsPanel'
import AuditCard from '@nidus/ui/AuditCard'
import AuditField from '@nidus/ui/AuditField'
import AuditTimestampPair from '@nidus/ui/AuditTimestampPair'
import { humanizeAuditToken, resolveAuditUserLabels } from '@nidus/shared/utils/auditDisplayUtils'

import { getDisplayRowNumber } from '@nidus/shared/utils/tableRowNumberUtils'
import RegionalDateInput from '@nidus/ui/RegionalDateInput'

const EMPTY_RISK_FORM = {
  risk_title: '',
  risk_code: '',
  risk_description: '',
  risk_category: '',
  risk_type: 'threat',
  probability: 3,
  impact: 3,
  response_strategy: '',
  response_strategy_description: '',
  risk_owner_user_id: '',
  target_mitigation_date: '',
  next_review_date: '',
  impact_description: '',
  potential_consequences: '',
  affected_areas: [],
  task_id: '',
  work_package_id: '',
}

function buildRiskFormSnapshot(data) {
  return JSON.stringify({
    risk_title: data.risk_title || '',
    risk_code: data.risk_code || '',
    risk_description: data.risk_description || '',
    risk_category: data.risk_category || '',
    risk_type: data.risk_type || 'threat',
    probability: data.probability ?? 3,
    impact: data.impact ?? 3,
    response_strategy: data.response_strategy || '',
    response_strategy_description: data.response_strategy_description || '',
    risk_owner_user_id: data.risk_owner_user_id || '',
    target_mitigation_date: data.target_mitigation_date || '',
    next_review_date: data.next_review_date || '',
    impact_description: data.impact_description || '',
    potential_consequences: data.potential_consequences || '',
    affected_areas: [...(data.affected_areas || [])],
    task_id: data.task_id || '',
    work_package_id: data.work_package_id || '',
  })
}

function riskToFormData(risk, linkedTaskId, linkedWorkPackageId) {
  if (!risk) {
    return {
      ...EMPTY_RISK_FORM,
      task_id: linkedTaskId || '',
      work_package_id: linkedWorkPackageId || '',
    }
  }
  return {
    risk_title: risk.risk_title || '',
    risk_code: risk.risk_code || '',
    risk_description: risk.risk_description || '',
    risk_category: risk.risk_category || '',
    risk_type: risk.risk_type || 'threat',
    probability: risk.probability || 3,
    impact: risk.impact || 3,
    response_strategy: risk.response_strategy || '',
    response_strategy_description: risk.response_strategy_description || '',
    risk_owner_user_id: risk.risk_owner_user_id || '',
    target_mitigation_date: risk.target_mitigation_date ? format(new Date(risk.target_mitigation_date), 'yyyy-MM-dd') : '',
    next_review_date: risk.next_review_date ? format(new Date(risk.next_review_date), 'yyyy-MM-dd') : '',
    impact_description: risk.impact_description || '',
    potential_consequences: risk.potential_consequences || '',
    affected_areas: risk.affected_areas || [],
    task_id: risk.task_id || '',
    work_package_id: risk.work_package_id || '',
  }
}

function RiskFormBody({ risk, projectId, onSave, onCancel, onHoldComplete, linkedTaskId, linkedWorkPackageId, variant = 'modal' }) {
  const [formData, setFormData] = useState(EMPTY_RISK_FORM)
  const [baselineSnapshot, setBaselineSnapshot] = useState('')
  const [teamMembers, setTeamMembers] = useState([])
  const [tasks, setTasks] = useState([])
  const [workPackages, setWorkPackages] = useState([])
  const [saving, setSaving] = useState(false)
  const [newArea, setNewArea] = useState('')
  const [formTab, setFormTab] = useState('details')
  const [auditUserLabels, setAuditUserLabels] = useState({})

  const isDirty = useMemo(
    () => baselineSnapshot !== '' && buildRiskFormSnapshot(formData) !== baselineSnapshot,
    [formData, baselineSnapshot],
  )
  const { confirmDiscard } = useUnsavedChangesGuard(isDirty, 'You have unsaved risk changes.')
  const { showSuccess, modal: successModal } = useSuccessModal()

  const handleCancel = () => confirmDiscard(onCancel)

  useEffect(() => {
    const next = riskToFormData(risk, linkedTaskId, linkedWorkPackageId)
    setFormData(next)
    setBaselineSnapshot(buildRiskFormSnapshot(next))
    fetchTeamMembers()
    fetchLinkedItems()
  }, [risk, projectId, linkedTaskId, linkedWorkPackageId])

  useEffect(() => {
    if (formTab !== 'audit' || !risk) return
    let cancelled = false
    ;(async () => {
      const labels = await resolveAuditUserLabels(supabase, [
        risk.created_by,
        risk.updated_by,
        risk.identified_by_user_id,
        risk.risk_owner_user_id,
      ])
      if (!cancelled) setAuditUserLabels(labels || {})
    })()
    return () => { cancelled = true }
  }, [formTab, risk])

  const fetchTeamMembers = async () => {
    try {
      const { data, error } = await supabase
        .from('project_memberships')
        .select(`
          id,
          user_id,
          user:user_id (id, email, full_name)
        `)
        .eq('project_id', projectId)
        .eq('is_active', true)

      if (error) throw error
      setTeamMembers((data || []).filter((m) => m.user_id))
    } catch (error) {
      console.error('Error fetching team members:', error)
    }
  }

  const fetchLinkedItems = async () => {
    try {
      // Fetch tasks
      const { data: tasksData } = await supabase
        .from('tasks')
        .select('id, task_name')
        .eq('project_id', projectId)
        .eq('is_deleted', false)
        .order('task_name', { ascending: true })
      if (tasksData) setTasks(tasksData)

      // Fetch work packages
      const { data: wpData } = await supabase
        .from('work_packages')
        .select('id, work_package_name, work_package_code')
        .eq('project_id', projectId)
        .eq('is_deleted', false)
        .order('work_package_name', { ascending: true })
      if (wpData) setWorkPackages(wpData)
    } catch (error) {
      console.error('Error fetching linked items:', error)
    }
  }

  const handleChange = (e) => {
    const { name, value } = e.target
    setFormData(prev => ({ ...prev, [name]: value }))
  }

  const handleAddArea = () => {
    if (newArea.trim()) {
      setFormData(prev => ({
        ...prev,
        affected_areas: [...prev.affected_areas, newArea.trim()]
      }))
      setNewArea('')
    }
  }

  const handleRemoveArea = (index) => {
    setFormData(prev => ({
      ...prev,
      affected_areas: prev.affected_areas.filter((_, i) => i !== index)
    }))
  }

  const calculateRiskScore = () => {
    return formData.probability * formData.impact
  }

  const getRiskLevel = (score) => {
    if (score >= 20) return 'critical'
    if (score >= 12) return 'high'
    if (score >= 6) return 'medium'
    return 'low'
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setSaving(true)

    try {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) throw new Error('User not authenticated')

      const submitData = {
        ...formData,
        project_id: projectId,
        risk_owner_user_id: formData.risk_owner_user_id || null,
        target_mitigation_date: formData.target_mitigation_date || null,
        next_review_date: formData.next_review_date || null,
        task_id: formData.task_id || null,
        work_package_id: formData.work_package_id || null,
        status: risk ? risk.status : 'identified',
        identified_by_user_id: user.id,
        updated_by: user.id,
      }

      let riskCode = risk?.risk_code

      if (risk) {
        // Update
        const { error } = await supabase
          .from('risks')
          .update(submitData)
          .eq('id', risk.id)

        if (error) throw error
      } else {
        // Create
        submitData.created_by = user.id
        const { data, error } = await supabase
          .from('risks')
          .insert(submitData)
          .select('risk_code')
          .single()

        if (error) throw error
        riskCode = data?.risk_code
      }

      setBaselineSnapshot(buildRiskFormSnapshot(formData))
      showSuccess({
        recordId: riskCode,
        operation: risk ? 'updated' : 'created',
        message: `Risk ${risk ? 'updated' : 'created'} successfully.`,
        onOk: onSave,
      })
    } catch (error) {
      console.error('Error saving risk:', error)
      alert('Error saving risk: ' + error.message)
    } finally {
      setSaving(false)
    }
  }

  const riskScore = calculateRiskScore()
  const riskLevel = getRiskLevel(riskScore)

  return (
    <>
    {successModal}
    <FormSurface
      variant={variant}
      title={risk ? 'Edit Risk' : 'Create Risk'}
      icon={AlertTriangle}
      onClose={handleCancel}
    >
        <form onSubmit={handleSubmit} className="p-6 space-y-6">
          <DetailAuditTabList activeTab={formTab} onChange={setFormTab} />

          {formTab === 'audit' && (
            !risk?.id ? (
              <p className="text-sm text-gray-500 dark:text-gray-400">Audit details appear after this risk is saved.</p>
            ) : (
              <AuditDetailsPanel description="Who created or changed this risk, and how it is classified.">
                <AuditCard title="Identity" description="How this risk is labelled and tracked.">
                  <AuditField label="Risk code" value={risk.risk_code} />
                  <AuditField label="Title" value={formData.risk_title || risk.risk_title} />
                  <AuditField label="Type" value={humanizeAuditToken(formData.risk_type || risk.risk_type)} />
                  <AuditField label="Status" value={humanizeAuditToken(risk.status)} />
                  <AuditField label="Record status" value={humanizeAuditToken(risk.record_status)} />
                </AuditCard>
                <AuditCard title="Classification" description="Where this risk sits.">
                  <AuditField label="Category" value={humanizeAuditToken(formData.risk_category || risk.risk_category)} />
                  <AuditField label="Response strategy" value={humanizeAuditToken(formData.response_strategy || risk.response_strategy)} />
                  <AuditField
                    label="Risk owner"
                    value={
                      formData.risk_owner_user_id || risk.risk_owner_user_id
                        ? auditUserLabels[formData.risk_owner_user_id || risk.risk_owner_user_id] || null
                        : null
                    }
                  />
                  <AuditField
                    label="Identified by"
                    value={risk.identified_by_user_id ? auditUserLabels[risk.identified_by_user_id] || null : null}
                  />
                </AuditCard>
                <AuditCard title="Record history" description="When this risk was created and last changed.">
                  <AuditField label="Created by" value={risk.created_by ? auditUserLabels[risk.created_by] || null : null} />
                  <AuditTimestampPair dateLabel="Created at" value={risk.created_at} />
                  <AuditField label="Updated by" value={risk.updated_by ? auditUserLabels[risk.updated_by] || null : null} />
                  <AuditTimestampPair dateLabel="Last updated" value={risk.updated_at} />
                  <AuditTimestampPair dateLabel="Target mitigation date" value={risk.target_mitigation_date || formData.target_mitigation_date} />
                  <AuditTimestampPair dateLabel="Next review date" value={risk.next_review_date || formData.next_review_date} />
                </AuditCard>
              </AuditDetailsPanel>
            )
          )}

          {formTab === 'details' && (
          <>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <FieldLabelWithHelp helpKey="public.risks.risk_title" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2" required>
                Risk Title *
              </FieldLabelWithHelp>
              <input
                type="text"
                name="risk_title"
                value={formData.risk_title}
                onChange={handleChange}
                required
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
              />
            </div>
            <div>
              <FieldLabelWithHelp helpKey="public.risks.risk_code" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Risk Code
              </FieldLabelWithHelp>
              <input
                type="text"
                name="risk_code"
                value={formData.risk_code}
                onChange={handleChange}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                placeholder="e.g., RISK-001"
              />
            </div>
          </div>

          <div>
            <FieldLabelWithHelp helpKey="public.risks.risk_description" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2" required>
              Risk Description *
            </FieldLabelWithHelp>
            <textarea
              name="risk_description"
              value={formData.risk_description}
              onChange={handleChange}
              rows={5}
              required
              className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <FieldLabelWithHelp helpKey="public.risks.risk_type" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Risk Type
              </FieldLabelWithHelp>
              <select
                name="risk_type"
                value={formData.risk_type}
                onChange={handleChange}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
              >
                <option value="threat">Threat</option>
                <option value="opportunity">Opportunity</option>
              </select>
            </div>
            <div>
              <FieldLabelWithHelp helpKey="public.risks.risk_category" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Category
              </FieldLabelWithHelp>
              <select
                name="risk_category"
                value={formData.risk_category}
                onChange={handleChange}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
              >
                <option value="">Select Category</option>
                <option value="technical">Technical</option>
                <option value="schedule">Schedule</option>
                <option value="resource">Resource</option>
                <option value="financial">Financial</option>
                <option value="quality">Quality</option>
                <option value="external">External</option>
                <option value="organizational">Organizational</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div>
              <FieldLabelWithHelp helpKey="public.risks.response_strategy" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Response Strategy
              </FieldLabelWithHelp>
              <select
                name="response_strategy"
                value={formData.response_strategy}
                onChange={handleChange}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
              >
                <option value="">Select Strategy</option>
                <option value="avoid">Avoid</option>
                <option value="transfer">Transfer</option>
                <option value="mitigate">Mitigate</option>
                <option value="accept">Accept</option>
                <option value="exploit">Exploit (Opportunity)</option>
              </select>
            </div>
          </div>

          {/* Probability and Impact Matrix */}
          <div className="bg-gray-50 dark:bg-gray-700 rounded-lg p-4">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
              Risk Assessment
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <FieldLabelWithHelp helpKey="public.risks.probability" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2" required>
                  Probability (1-5) *
                </FieldLabelWithHelp>
                <div className="flex items-center gap-2">
                  <input
                    type="range"
                    name="probability"
                    min="1"
                    max="5"
                    value={formData.probability}
                    onChange={handleChange}
                    className="flex-1"
                  />
                  <span className="text-lg font-semibold text-gray-900 dark:text-white w-8 text-center">
                    {formData.probability}
                  </span>
                </div>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                  1=Very Low, 2=Low, 3=Medium, 4=High, 5=Very High
                </p>
              </div>
              <div>
                <FieldLabelWithHelp helpKey="public.risks.impact" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2" required>
                  Impact (1-5) *
                </FieldLabelWithHelp>
                <div className="flex items-center gap-2">
                  <input
                    type="range"
                    name="impact"
                    min="1"
                    max="5"
                    value={formData.impact}
                    onChange={handleChange}
                    className="flex-1"
                  />
                  <span className="text-lg font-semibold text-gray-900 dark:text-white w-8 text-center">
                    {formData.impact}
                  </span>
                </div>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                  1=Very Low, 2=Low, 3=Medium, 4=High, 5=Very High
                </p>
              </div>
            </div>
            <div className="mt-4 p-3 bg-white dark:bg-gray-800 rounded-lg">
              <div className="flex items-center justify-between">
                <span className="text-sm text-gray-600 dark:text-gray-400">Risk Score:</span>
                <span className="text-2xl font-bold text-gray-900 dark:text-white">{riskScore}</span>
              </div>
              <div className="flex items-center justify-between mt-2">
                <span className="text-sm text-gray-600 dark:text-gray-400">Risk Level:</span>
                <span className={`px-3 py-1 rounded text-sm font-medium ${
                  riskLevel === 'critical' ? 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300' :
                  riskLevel === 'high' ? 'bg-orange-100 text-orange-800 dark:bg-orange-900/30 dark:text-orange-300' :
                  riskLevel === 'medium' ? 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-300' :
                  'bg-gray-100 text-gray-800 dark:bg-gray-700 dark:text-gray-300'
                }`}>
                  {riskLevel.toUpperCase()}
                </span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <FieldLabelWithHelp helpKey="public.risks.risk_owner_user_id" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2" listOptions={false}>
                <User className="h-4 w-4 inline mr-1" />
                Risk Owner
              </FieldLabelWithHelp>
              <select
                name="risk_owner_user_id"
                value={formData.risk_owner_user_id}
                onChange={handleChange}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
              >
                <option value="">Unassigned</option>
                {teamMembers.map((member, index) => (
                  <option key={member.user_id} value={member.user_id}>
                    {member.user?.full_name || member.user?.email}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <FieldLabelWithHelp helpKey="public.risks.response_strategy_description" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Response Strategy Description
              </FieldLabelWithHelp>
              <textarea
                name="response_strategy_description"
                value={formData.response_strategy_description}
                onChange={handleChange}
                rows={2}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <FieldLabelWithHelp helpKey="public.risks.target_mitigation_date" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                <Calendar className="h-4 w-4 inline mr-1" />
                Target Mitigation Date
              </FieldLabelWithHelp>
              <RegionalDateInput eventStyle
                name="target_mitigation_date"
                value={formData.target_mitigation_date}
                onChange={handleChange}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
              />
            </div>
            <div>
              <FieldLabelWithHelp helpKey="public.risks.next_review_date" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                <Calendar className="h-4 w-4 inline mr-1" />
                Next Review Date
              </FieldLabelWithHelp>
              <RegionalDateInput eventStyle
                name="next_review_date"
                value={formData.next_review_date}
                onChange={handleChange}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
              />
            </div>
          </div>

          <div>
            <FieldLabelWithHelp helpKey="public.risks.impact_description" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              Impact Description
            </FieldLabelWithHelp>
            <textarea
              name="impact_description"
              value={formData.impact_description}
              onChange={handleChange}
              rows={3}
              className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
            />
          </div>

          <div>
            <FieldLabelWithHelp helpKey="public.risks.potential_consequences" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              Potential Consequences
            </FieldLabelWithHelp>
            <textarea
              name="potential_consequences"
              value={formData.potential_consequences}
              onChange={handleChange}
              rows={3}
              className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
            />
          </div>

          {/* Link to Related Items */}
          <div className="bg-gray-50 dark:bg-gray-700 rounded-lg p-4">
            <h3 className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-3">
              Link to Related Items (Optional)
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <FieldLabelWithHelp helpKey="public.risks.task_id" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2" listOptions={false}>
                  Link to Task
                </FieldLabelWithHelp>
                <select
                  name="task_id"
                  value={formData.task_id}
                  onChange={handleChange}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100"
                >
                  <option value="">No Task Link</option>
                  {tasks.map((task, index) => (
                    <option key={task.id} value={task.id}>
                      {task.task_name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <FieldLabelWithHelp helpKey="public.risks.work_package_id" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2" listOptions={false}>
                  Link to Work Package
                </FieldLabelWithHelp>
                <select
                  name="work_package_id"
                  value={formData.work_package_id}
                  onChange={handleChange}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100"
                >
                  <option value="">No Work Package Link</option>
                  {workPackages.map((wp) => (
                    <option key={wp.id} value={wp.id}>
                      {wp.work_package_code || wp.work_package_name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div>
            <FieldLabelWithHelp helpKey="public.risks.affected_areas" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              Affected Areas
            </FieldLabelWithHelp>
            <div className="flex gap-2 mb-2">
              <input
                type="text"
                value={newArea}
                onChange={(e) => setNewArea(e.target.value)}
                onKeyPress={(e) => e.key === 'Enter' && (e.preventDefault(), handleAddArea())}
                placeholder="Add affected area..."
                className="flex-1 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
              />
              <button
                type="button"
                onClick={handleAddArea}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg"
              >
                Add
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {formData.affected_areas.map((area, index) => (
                <span
                  key={index}
                  className="inline-flex items-center gap-1 px-2 py-1 bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 rounded text-sm"
                >
                  {area}
                  <button
                    type="button"
                    onClick={() => handleRemoveArea(index)}
                    className="text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          </div>
          </>
          )}

          <div className="flex justify-end gap-3 pt-4 border-t border-gray-200 dark:border-gray-700">
            <HoldButton
              entityType="risk"
              entityId={risk?.id}
              formData={formData}
              projectId={projectId}
              onHoldComplete={onHoldComplete || onCancel}
            />
            <button
              type="button"
              onClick={handleCancel}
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
              {saving ? 'Saving...' : risk ? 'Update' : 'Create'} Risk
            </button>
          </div>
        </form>
    </FormSurface>
    </>
  )
}

// v1345 slice 4: field help for this component (public.risks.<column>). It carries its own scope,
// so every page that renders it shows the help.
const HELP_KEYS = [
  'risk_title', 'risk_code', 'risk_description', 'risk_type', 'risk_category', 'response_strategy',
  'probability', 'impact', 'risk_owner_user_id', 'response_strategy_description', 'target_mitigation_date',
  'next_review_date', 'impact_description', 'potential_consequences', 'task_id', 'work_package_id',
  'affected_areas',
].map((name) => `public.risks.${name}`)

export default function RiskForm(props) {
  return (
    <FieldHelpScope helpKeys={HELP_KEYS}>
      <RiskFormBody {...props} />
    </FieldHelpScope>
  )
}
