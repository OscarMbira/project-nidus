/**
 * Stage Plan Form Component
 * Wizard-style form for creating/editing Stage Plans
 */

import { useState, useEffect } from 'react'
import { FileText, Calendar, DollarSign, Users, Package, Shield, CheckCircle, ArrowRight, ArrowLeft, X, Save } from 'lucide-react'
import { useThemeContext } from '@nidus/shared/context/ThemeContext'
import { createStagePlan, updateStagePlan, getStagePlanById, validateCompleteness } from '../../services/stagePlanService'
import { addMilestone, getMilestones } from '../../services/planMilestoneService'
import { addResource, getResources } from '../../services/planResourceService'
import { addProduct, getProducts } from '../../services/stagePlanProductService'
import { platformDb } from '../../services/supabase/supabaseClient'
import DetailAuditTabList from '@nidus/ui/DetailAuditTabList'
import AuditDetailsPanel from '@nidus/ui/AuditDetailsPanel'
import AuditCard from '@nidus/ui/AuditCard'
import AuditField from '@nidus/ui/AuditField'
import AuditTimestampPair from '@nidus/ui/AuditTimestampPair'
import { humanizeAuditToken, resolveAuditUserLabels } from '@nidus/shared/utils/auditDisplayUtils'
import StagePlanOverviewSection from './StagePlanOverviewSection'
import StagePlanScheduleSection from './StagePlanScheduleSection'
import StagePlanBudgetSection from './StagePlanBudgetSection'
import StagePlanResourceSection from './StagePlanResourceSection'
import StagePlanProductsSection from './StagePlanProductsSection'
import StagePlanRiskSection from './StagePlanRiskSection'
import CompletenessIndicator from './CompletenessIndicator'

const FORM_STEPS = [
  { id: 'overview', label: 'Overview', icon: FileText, description: 'Stage plan overview' },
  { id: 'schedule', label: 'Schedule', icon: Calendar, description: 'Dates, milestones' },
  { id: 'budget', label: 'Budget', icon: DollarSign, description: 'Stage budget' },
  { id: 'resources', label: 'Resources', icon: Users, description: 'Resource requirements' },
  { id: 'products', label: 'Products', icon: Package, description: 'Products/deliverables' },
  { id: 'risks', label: 'Risks & Quality', icon: Shield, description: 'Risk and quality summary' },
  { id: 'review', label: 'Review', icon: CheckCircle, description: 'Completeness check' },
]

export default function StagePlanForm({
  projectId,
  projectPlanId,
  stageNumber,
  planId = null,
  mode = 'create',
  onSave,
  onCancel
}) {
  const { theme } = useThemeContext()
  const [activeStep, setActiveStep] = useState(0)
  const [formData, setFormData] = useState({
    stage_name: '',
    stage_description: '',
    stage_objectives: '',
    plan_title: '',
    plan_description: '',
    plan_purpose: '',
    plan_scope: '',
    planning_approach: '',
    planning_assumptions: '',
    planning_constraints: '',
    planned_start_date: '',
    planned_end_date: '',
    stage_budget: null,
    budget_currency: 'USD',
    contingency_amount: null,
    resource_requirements: '',
    products_summary: '',
    acceptance_criteria: '',
    work_packages_summary: '',
    risk_summary: '',
    quality_summary: '',
    stage_boundary_id: null,
    project_phase_id: null,
    project_plan_id: projectPlanId,
    author_id: null,
    owner_id: null,
    status: 'draft'
  })
  const [milestones, setMilestones] = useState([])
  const [resources, setResources] = useState([])
  const [products, setProducts] = useState([])
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [errors, setErrors] = useState({})
  const [completeness, setCompleteness] = useState(null)
  const [formTab, setFormTab] = useState('wizard')
  const [auditUserLabels, setAuditUserLabels] = useState({})

  useEffect(() => {
    if (planId && mode !== 'create') {
      loadPlan()
    } else if (stageNumber) {
      setFormData(prev => ({ ...prev, stage_number: stageNumber }))
    }
  }, [planId, mode, stageNumber])

  useEffect(() => {
    if (formTab !== 'audit' || !planId) return
    let cancelled = false
    ;(async () => {
      const labels = await resolveAuditUserLabels(platformDb, [formData.created_by, formData.updated_by])
      if (!cancelled) setAuditUserLabels(labels || {})
    })()
    return () => { cancelled = true }
  }, [formTab, planId, formData.created_by, formData.updated_by])

  useEffect(() => {
    if (planId && formData.planned_start_date && formData.planned_end_date) {
      checkCompleteness()
    }
  }, [planId, formData])

  const loadPlan = async () => {
    try {
      setLoading(true)
      const result = await getStagePlanById(planId)
      if (result.success) {
        setFormData(result.data)
        
        const milestonesResult = await getMilestones(planId, 'stage_plan')
        if (milestonesResult.success) {
          setMilestones(milestonesResult.data || [])
        }
        
        const resourcesResult = await getResources(planId, 'stage_plan')
        if (resourcesResult.success) {
          setResources(resourcesResult.data || [])
        }
        
        const productsResult = await getProducts(planId)
        if (productsResult.success) {
          setProducts(productsResult.data || [])
        }
      }
    } catch (error) {
      console.error('Error loading plan:', error)
      alert('Error loading plan: ' + error.message)
    } finally {
      setLoading(false)
    }
  }

  const checkCompleteness = async () => {
    if (!planId) return
    try {
      const result = await validateCompleteness(planId)
      if (result.success) {
        setCompleteness(result.data)
      }
    } catch (error) {
      console.error('Error checking completeness:', error)
    }
  }

  const handleChange = (field, value) => {
    setFormData(prev => ({ ...prev, [field]: value }))
    if (errors[field]) {
      setErrors(prev => {
        const newErrors = { ...prev }
        delete newErrors[field]
        return newErrors
      })
    }
  }

  const handleNext = () => {
    if (activeStep < FORM_STEPS.length - 1) {
      setActiveStep(activeStep + 1)
    }
  }

  const handlePrevious = () => {
    if (activeStep > 0) {
      setActiveStep(activeStep - 1)
    }
  }

  const validateStep = () => {
    const step = FORM_STEPS[activeStep].id
    const newErrors = {}

    if (step === 'overview') {
      if (!formData.stage_name || formData.stage_name.length < 3) {
        newErrors.stage_name = 'Stage name must be at least 3 characters'
      }
      if (!formData.plan_title || formData.plan_title.length < 3) {
        newErrors.plan_title = 'Plan title must be at least 3 characters'
      }
      if (!formData.plan_purpose || formData.plan_purpose.length < 50) {
        newErrors.plan_purpose = 'Plan purpose must be at least 50 characters'
      }
      if (!formData.plan_scope || formData.plan_scope.length < 50) {
        newErrors.plan_scope = 'Plan scope must be at least 50 characters'
      }
    }

    if (step === 'schedule') {
      if (!formData.planned_start_date) {
        newErrors.planned_start_date = 'Planned start date is required'
      }
      if (!formData.planned_end_date) {
        newErrors.planned_end_date = 'Planned end date is required'
      }
      if (formData.planned_start_date && formData.planned_end_date && 
          new Date(formData.planned_end_date) < new Date(formData.planned_start_date)) {
        newErrors.planned_end_date = 'End date must be after start date'
      }
    }

    setErrors(newErrors)
    return Object.keys(newErrors).length === 0
  }

  const handleSave = async () => {
    if (!validateStep()) {
      return
    }

    try {
      setSaving(true)
      let result

      if (mode === 'create') {
        result = await createStagePlan(projectId, stageNumber, formData)
      } else {
        result = await updateStagePlan(planId, formData)
      }

      if (result.success) {
        if (onSave) {
          onSave(result.data)
        }
      } else {
        alert('Error saving plan: ' + result.error)
      }
    } catch (error) {
      console.error('Error saving plan:', error)
      alert('Error saving plan: ' + error.message)
    } finally {
      setSaving(false)
    }
  }

  const renderStepContent = () => {
    const step = FORM_STEPS[activeStep].id

    switch (step) {
      case 'overview':
        return (
          <StagePlanOverviewSection
            formData={formData}
            onChange={handleChange}
            errors={errors}
            mode={mode}
            projectId={projectId}
          />
        )
      case 'schedule':
        return (
          <StagePlanScheduleSection
            formData={formData}
            onChange={handleChange}
            errors={errors}
            milestones={milestones}
            setMilestones={setMilestones}
            planId={planId}
            mode={mode}
          />
        )
      case 'budget':
        return (
          <StagePlanBudgetSection
            formData={formData}
            onChange={handleChange}
            errors={errors}
            mode={mode}
          />
        )
      case 'resources':
        return (
          <StagePlanResourceSection
            formData={formData}
            onChange={handleChange}
            resources={resources}
            setResources={setResources}
            planId={planId}
            mode={mode}
          />
        )
      case 'products':
        return (
          <StagePlanProductsSection
            formData={formData}
            onChange={handleChange}
            products={products}
            setProducts={setProducts}
            planId={planId}
            mode={mode}
            projectId={projectId}
          />
        )
      case 'risks':
        return (
          <StagePlanRiskSection
            formData={formData}
            onChange={handleChange}
            mode={mode}
            projectId={projectId}
          />
        )
      case 'review':
        return (
          <div className="space-y-6">
            <CompletenessIndicator completeness={completeness} />
            <div className="bg-gray-50 dark:bg-gray-800 p-6 rounded-lg">
              <h3 className="text-lg font-semibold mb-4">Plan Summary</h3>
              <div className="space-y-2 text-sm">
                <p><strong>Stage:</strong> {formData.stage_name || 'Not set'}</p>
                <p><strong>Title:</strong> {formData.plan_title || 'Not set'}</p>
                <p><strong>Start Date:</strong> {formData.planned_start_date || 'Not set'}</p>
                <p><strong>End Date:</strong> {formData.planned_end_date || 'Not set'}</p>
                <p><strong>Budget:</strong> {formData.stage_budget ? `$${formData.stage_budget}` : 'Not set'}</p>
                <p><strong>Milestones:</strong> {milestones.length}</p>
                <p><strong>Resources:</strong> {resources.length}</p>
                <p><strong>Products:</strong> {products.length}</p>
              </div>
            </div>
          </div>
        )
      default:
        return null
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center p-8">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto mb-4"></div>
          <p className="text-gray-600 dark:text-gray-400">Loading plan...</p>
        </div>
      </div>
    )
  }

  return (
    <div className={`${theme === 'dark' ? 'dark' : ''} bg-white dark:bg-gray-900 min-h-screen`}>
      <div className="max-w-7xl mx-auto px-4 py-6">
        <div className="mb-6 flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-gray-900 dark:text-white">
              {mode === 'create' ? 'Create Stage Plan' : mode === 'edit' ? 'Edit Stage Plan' : 'View Stage Plan'}
            </h1>
            <p className="text-sm text-gray-600 dark:text-gray-400 mt-1">
              {FORM_STEPS[activeStep].description}
            </p>
          </div>
          {onCancel && (
            <button
              onClick={onCancel}
              className="p-2 text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        <DetailAuditTabList activeTab={formTab} onChange={setFormTab} />

        {formTab === 'audit' && (
          <div className="mt-6">
            {!planId ? (
              <p className="text-sm text-gray-500 dark:text-gray-400">Audit details appear after this plan is saved.</p>
            ) : (
              <AuditDetailsPanel description="Who created or changed this stage plan, and how it is classified.">
                <AuditCard title="Identity" description="How this plan is labelled and tracked.">
                  <AuditField label="Stage name" value={formData.stage_name} />
                  <AuditField label="Plan title" value={formData.plan_title} />
                  <AuditField label="Status" value={humanizeAuditToken(formData.status)} />
                </AuditCard>
                <AuditCard title="Classification" description="Where this plan sits.">
                  <AuditField label="Project" value={formData.project?.project_name} />
                  <AuditField label="Author" value={formData.author?.full_name || formData.author?.email} />
                  <AuditField label="Owner" value={formData.owner?.full_name || formData.owner?.email} />
                </AuditCard>
                <AuditCard title="Record history" description="When this plan was created and last changed.">
                  <AuditField label="Created by" value={formData.created_by ? auditUserLabels[formData.created_by] || null : null} />
                  <AuditTimestampPair dateLabel="Created at" value={formData.created_at} />
                  <AuditField label="Updated by" value={formData.updated_by ? auditUserLabels[formData.updated_by] || null : null} />
                  <AuditTimestampPair dateLabel="Last updated" value={formData.updated_at} />
                </AuditCard>
              </AuditDetailsPanel>
            )}
          </div>
        )}

        {formTab === 'wizard' && (
        <>
        <div className="mb-8">
          <div className="flex items-center justify-between">
            {FORM_STEPS.map((step, index) => {
              const StepIcon = step.icon
              const isActive = index === activeStep
              const isCompleted = index < activeStep

              return (
                <div key={step.id} className="flex items-center flex-1">
                  <div className="flex flex-col items-center flex-1">
                    <div
                      className={`w-10 h-10 rounded-full flex items-center justify-center border-2 ${
                        isActive
                          ? 'border-blue-600 bg-blue-600 text-white'
                          : isCompleted
                          ? 'border-green-600 bg-green-700 text-white'
                          : 'border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-500 dark:text-gray-400'
                      }`}
                    >
                      <StepIcon className="w-5 h-5" />
                    </div>
                    <p className={`text-xs mt-2 text-center ${isActive ? 'font-semibold text-blue-600 dark:text-blue-400' : 'text-gray-500 dark:text-gray-400'}`}>
                      {step.label}
                    </p>
                  </div>
                  {index < FORM_STEPS.length - 1 && (
                    <div className={`flex-1 h-0.5 mx-2 ${isCompleted ? 'bg-green-600' : 'bg-gray-300 dark:bg-gray-600'}`} />
                  )}
                </div>
              )
            })}
          </div>
        </div>

        <div className="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 p-6 mb-6">
          {renderStepContent()}
        </div>

        <div className="flex items-center justify-between">
          <button
            onClick={handlePrevious}
            disabled={activeStep === 0}
            className="flex items-center px-4 py-2 text-sm font-medium text-gray-700 dark:text-gray-300 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <ArrowLeft className="w-4 h-4 mr-2" />
            Previous
          </button>

          <div className="flex items-center gap-3">
            {mode !== 'view' && (
              <button
                onClick={handleSave}
                disabled={saving}
                className="flex items-center px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Save className="w-4 h-4 mr-2" />
                {saving ? 'Saving...' : 'Save'}
              </button>
            )}
            {activeStep < FORM_STEPS.length - 1 && (
              <button
                onClick={() => {
                  if (validateStep()) {
                    handleNext()
                  }
                }}
                className="flex items-center px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700"
              >
                Next
                <ArrowRight className="w-4 h-4 ml-2" />
              </button>
            )}
            {activeStep === FORM_STEPS.length - 1 && mode !== 'view' && (
              <button
                onClick={handleSave}
                disabled={saving}
                className="flex items-center px-4 py-2 text-sm font-medium text-white bg-green-700 rounded-lg hover:bg-green-800 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <CheckCircle className="w-4 h-4 mr-2" />
                {saving ? 'Saving...' : 'Save & Complete'}
              </button>
            )}
          </div>
        </div>
        </>
        )}
      </div>
    </div>
  )
}
