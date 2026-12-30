/**
 * Enhanced Risk Form Component
 * Multi-step wizard for creating/editing risks with Cause-Event-Effect structure
 * and pre/post response assessment
 */

import { useState, useEffect } from 'react'
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import FieldLabelWithHelp from '@nidus/ui/FieldLabelWithHelp'
import { useLocation, useNavigate } from 'react-router-dom'
import { Save, ArrowRight, ArrowLeft, AlertTriangle, TrendingUp, FileText, Target, Users, CheckCircle } from 'lucide-react'
import { platformDb } from '@nidus/supabase'
import { createRisk, updateRisk } from '../../services/riskService'
import FormSurface, { resolveOversightFormVariant } from '@nidus/ui/FormSurface'
import RecordLifecycleFieldLock, { isRecordLifecycleLocked } from '@nidus/ui/RecordLifecycleFieldLock'
import InheritedRiskRegisterFields from '../../features/local-data-extensions/components/InheritedRiskRegisterFields'
import DetailAuditTabList from '@nidus/ui/DetailAuditTabList'
import AuditDetailsPanel from '@nidus/ui/AuditDetailsPanel'
import AuditCard from '@nidus/ui/AuditCard'
import AuditField from '@nidus/ui/AuditField'
import AuditTimestampPair from '@nidus/ui/AuditTimestampPair'
import { humanizeAuditToken, resolveAuditUserLabels } from '@nidus/shared/utils/auditDisplayUtils'
import SimilarRiskPanel from './SimilarRiskPanel'
import ImproveWordingButton from '@nidus/ui/lessonsToRisks/ImproveWordingButton'
import { acceptLesson, applyAiWording, mapLessonToRisk } from '@nidus/shared/services/lessonsToRisksService'
import { addRiskCategory, addRiskSubcategory, findSimilarRisks, getRiskCatalogueAccess, listRiskCatalogue } from '../../services/riskCategoryCatalogService'
import { similarCatalogueNames } from '@nidus/shared/utils/riskCategoryMatch'
import RegionalDateInput from '@nidus/ui/RegionalDateInput'
import QuantifiedRiskFields from '@nidus/planning/screens/qra/QuantifiedRiskFields.jsx'
import { quantifiedProblem } from '@nidus/planning/engine/qra/riskExposure.js'

// v1367: lessonPrefill (from lessons_to_risks_lesson_prefill) fills a new risk from a lesson; after the
// save the risk is linked to the lesson (lessons_to_risks_accept). projectRef is the project code or id.
function EnhancedRiskFormBody({ risk, projectId, projectRef = null, riskRegisterId, onSave, onCancel, variant: variantProp, accountId: accountIdProp = null, lessonPrefill = null }) {
  const location = useLocation()
  const navigate = useNavigate()
  // PM/PMO register routes always use the in-page surface; default elsewhere is page too.
  const variant =
    resolveOversightFormVariant(location.pathname) === 'page'
      ? 'page'
      : (variantProp ?? 'page')
  const [activeStep, setActiveStep] = useState(1)
  const [accountId, setAccountId] = useState(accountIdProp)
  const [formData, setFormData] = useState({
    // Step 1: Description
    risk_title: '',
    risk_type: 'threat',
    cause_description: '',
    event_description: '',
    effect_description: '',
    risk_category: '',
    sub_category: '',
    tags: [],
    
    // Step 2: Pre-Response Assessment
    pre_probability: 3,
    pre_probability_rationale: '',
    pre_impact: 3,
    pre_impact_rationale: '',
    pre_cost_impact: '',
    pre_schedule_impact_days: '',
    pre_probability_percent: '',
    pre_cost_min: '',
    pre_cost_ml: '',
    pre_cost_max: '',
    pre_schedule_days_min: '',
    pre_schedule_days_ml: '',
    pre_schedule_days_max: '',
    post_probability: 3,
    post_probability_percent: '',
    post_cost_impact: '',
    post_cost_min: '',
    post_cost_ml: '',
    post_cost_max: '',
    post_schedule_impact_days: '',
    post_schedule_days_min: '',
    post_schedule_days_ml: '',
    post_schedule_days_max: '',
    impact_distribution: 'triangular',
    qra_group_id: '',
    
    // Step 3: Proximity & Response
    proximity: 'within_project',
    proximity_date: '',
    proximity_notes: '',
    response_category: '',
    response_strategy: '',
    contingency_plan: '',
    trigger_conditions: '',
    
    // Step 4: Ownership
    risk_author_id: '',
    risk_owner_id: '',
    risk_actionee_id: '',
    date_registered: new Date().toISOString().split('T')[0],
    
    // Step 5: Links (optional)
    related_product_id: '',
    related_product_name: '',
    escalated_from_issue_id: '',
  })
  
  const [teamMembers, setTeamMembers] = useState([])
  const [saving, setSaving] = useState(false)
  const [errors, setErrors] = useState({})
  const [newTag, setNewTag] = useState('')
  const [riskCategories, setRiskCategories] = useState([])
  const [subCategories, setSubCategories] = useState([])
  const [subCategoriesError, setSubCategoriesError] = useState('')
  const [canAddCatalogue, setCanAddCatalogue] = useState(false)
  const [showAddCategory, setShowAddCategory] = useState(false)
  const [draftCategory, setDraftCategory] = useState('')
  const [showAddSubcategory, setShowAddSubcategory] = useState(false)
  const [draftSubcategory, setDraftSubcategory] = useState('')
  const [titleSimilarRisks, setTitleSimilarRisks] = useState([])
  const [draftSimilarNames, setDraftSimilarNames] = useState([])
  const [draftSimilarRisks, setDraftSimilarRisks] = useState([])
  const [formTab, setFormTab] = useState('wizard')
  const [aiError, setAiError] = useState('')
  const [auditUserLabels, setAuditUserLabels] = useState({})

  useEffect(() => {
    if (formTab !== 'audit' || !risk) return
    let cancelled = false
    ;(async () => {
      const labels = await resolveAuditUserLabels(platformDb, [risk.created_by, risk.updated_by])
      if (!cancelled) setAuditUserLabels(labels || {})
    })()
    return () => { cancelled = true }
  }, [formTab, risk])

  const steps = [
    { id: 1, title: 'Description', icon: FileText, description: 'Cause → Event → Effect' },
    { id: 2, title: 'Assessment', icon: Target, description: 'Pre-Response Assessment' },
    { id: 3, title: 'Response', icon: TrendingUp, description: 'Proximity & Strategy' },
    { id: 4, title: 'Ownership', icon: Users, description: 'Author, Owner, Actionee' },
    { id: 5, title: 'Review', icon: CheckCircle, description: 'Review & Save' }
  ]

  useEffect(() => {
    fetchTeamMembers()
    if (risk) {
      // Populate form from existing risk
      setFormData({
        risk_title: risk.risk_title || '',
        risk_type: risk.risk_type || 'threat',
        cause_description: risk.cause_description || '',
        event_description: risk.event_description || '',
        effect_description: risk.effect_description || '',
        risk_category: risk.risk_category || '',
        sub_category: risk.sub_category || '',
        tags: risk.tags || [],
        pre_probability: risk.pre_probability || 3,
        pre_probability_rationale: risk.pre_probability_rationale || '',
        pre_impact: risk.pre_impact || 3,
        pre_impact_rationale: risk.pre_impact_rationale || '',
        pre_cost_impact: risk.pre_cost_impact?.toString() || '',
        pre_schedule_impact_days: risk.pre_schedule_impact_days?.toString() || '',
        pre_probability_percent: risk.pre_probability_percent ?? '',
        pre_cost_min: risk.pre_cost_min ?? '',
        pre_cost_ml: risk.pre_cost_ml ?? risk.pre_cost_impact ?? '',
        pre_cost_max: risk.pre_cost_max ?? '',
        pre_schedule_days_min: risk.pre_schedule_days_min ?? '',
        pre_schedule_days_ml: risk.pre_schedule_days_ml ?? risk.pre_schedule_impact_days ?? '',
        pre_schedule_days_max: risk.pre_schedule_days_max ?? '',
        post_probability: risk.post_probability || 3,
        post_probability_percent: risk.post_probability_percent ?? '',
        post_cost_impact: risk.post_cost_impact?.toString() || '',
        post_cost_min: risk.post_cost_min ?? '',
        post_cost_ml: risk.post_cost_ml ?? risk.post_cost_impact ?? '',
        post_cost_max: risk.post_cost_max ?? '',
        post_schedule_impact_days: risk.post_schedule_impact_days?.toString() || '',
        post_schedule_days_min: risk.post_schedule_days_min ?? '',
        post_schedule_days_ml: risk.post_schedule_days_ml ?? risk.post_schedule_impact_days ?? '',
        post_schedule_days_max: risk.post_schedule_days_max ?? '',
        impact_distribution: risk.impact_distribution || 'triangular',
        qra_group_id: risk.qra_group_id || '',
        proximity: risk.proximity || 'within_project',
        proximity_date: risk.proximity_date ? risk.proximity_date.split('T')[0] : '',
        proximity_notes: risk.proximity_notes || '',
        response_category: risk.response_category || '',
        response_strategy: risk.response_strategy || '',
        contingency_plan: risk.contingency_plan || '',
        trigger_conditions: risk.trigger_conditions || '',
        risk_author_id: risk.risk_author_id || '',
        risk_owner_id: risk.risk_owner_id || '',
        risk_actionee_id: risk.risk_actionee_id || '',
        date_registered: risk.date_registered ? risk.date_registered.split('T')[0] : new Date().toISOString().split('T')[0],
        related_product_id: risk.related_product_id || '',
        related_product_name: risk.related_product_name || '',
        escalated_from_issue_id: risk.escalated_from_issue_id || '',
      })
    } else {
      // Set current user as author; v1367: fill from the lesson when the page was opened from a suggestion.
      setFormData(prev => ({
        ...prev,
        ...(lessonPrefill ? mapLessonToRisk(lessonPrefill, 'platform') : {}),
        date_registered: new Date().toISOString().split('T')[0]
      }))
    }
  }, [risk, projectId, lessonPrefill])

  useEffect(() => {
    if (accountIdProp) {
      setAccountId(accountIdProp)
      return
    }
    if (!projectId) {
      setAccountId(null)
      return
    }
    let cancelled = false
    platformDb
      .from('projects')
      .select('account_id')
      .eq('id', projectId)
      .maybeSingle()
      .then(({ data }) => {
        if (!cancelled) setAccountId(data?.account_id || null)
      })
    return () => {
      cancelled = true
    }
  }, [projectId, accountIdProp])

  const fetchTeamMembers = async () => {
    try {
      const { data, error } = await platformDb
        .from('user_projects')
        .select(`
          user:users!user_projects_user_id_fkey(
            id,
            full_name,
            email
          )
        `)
        .eq('project_id', projectId)
        .eq('is_deleted', false)

      if (error) throw error

      const members = (data || [])
        .map(up => up.user)
        .filter(u => u)

      setTeamMembers(members)
      
      // Set current user as author if new risk
      if (!risk) {
        const { data: { user } } = await platformDb.auth.getUser()
        if (user) {
          const currentUser = members.find(m => m.email === user.email)
          if (currentUser) {
            setFormData(prev => ({ ...prev, risk_author_id: currentUser.id }))
          }
        }
      }
    } catch (error) {
      console.error('Error fetching team members:', error)
    }
  }

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const access = await getRiskCatalogueAccess(accountId)
      if (cancelled) return
      setCanAddCatalogue(Boolean(access.canAdd))
      const listed = await listRiskCatalogue(access.accountId || accountId)
      if (cancelled) return
      if (!listed.success) {
        setRiskCategories([])
        setSubCategories([])
        setSubCategoriesError(listed.error || 'Sub-categories could not be loaded.')
        return
      }
      setSubCategoriesError('')
      setRiskCategories((listed.categories || []).filter((row) => row.is_active))
      setSubCategories((listed.subcategories || []).filter((row) => row.is_active))
    })()
    return () => { cancelled = true }
  }, [accountId])

  useEffect(() => {
    const handle = setTimeout(async () => {
      if (!accountId) return
      const risks = await findSimilarRisks(accountId, formData.risk_title, projectId)
      setTitleSimilarRisks(risks.success ? risks.data : [])
    }, 400)
    return () => clearTimeout(handle)
  }, [formData.risk_title, accountId, projectId])

  useEffect(() => {
    const draft = showAddSubcategory ? draftSubcategory : (showAddCategory ? draftCategory : '')
    const category = riskCategories.find((row) => row.category_name === formData.risk_category || row.category_code === formData.risk_category)
    const pool = showAddSubcategory
      ? subCategories
        .filter((row) => row.category_code === category?.category_code)
        .map((row) => ({ name: row.subcategory_name, value: row.subcategory_name }))
      : riskCategories.map((row) => ({ name: row.category_name, value: row.category_name }))
    setDraftSimilarNames(similarCatalogueNames(draft, pool))
    const handle = setTimeout(async () => {
      if (!accountId || draft.trim().length < 2) {
        setDraftSimilarRisks([])
        return
      }
      const risks = await findSimilarRisks(accountId, draft, projectId)
      setDraftSimilarRisks(risks.success ? risks.data : [])
    }, 400)
    return () => clearTimeout(handle)
  }, [draftCategory, draftSubcategory, showAddCategory, showAddSubcategory, riskCategories, subCategories, formData.risk_category, accountId, projectId])

  const saveDraftCategory = async () => {
    if (!accountId) return
    const result = await addRiskCategory(accountId, draftCategory)
    if (!result.success) {
      setSubCategoriesError(result.error)
      return
    }
    const created = result.data
    setRiskCategories((prev) => [...prev, created])
    handleChange('risk_category', created.category_name)
    setDraftCategory('')
    setShowAddCategory(false)
    setSubCategoriesError('')
  }

  const saveDraftSubcategory = async () => {
    const category = riskCategories.find((row) => row.category_name === formData.risk_category || row.category_code === formData.risk_category)
    if (!accountId || !category) return
    const result = await addRiskSubcategory(accountId, category.category_code, draftSubcategory)
    if (!result.success) {
      setSubCategoriesError(result.error)
      return
    }
    const created = result.data
    setSubCategories((prev) => [...prev, created])
    handleChange('sub_category', created.subcategory_name)
    setDraftSubcategory('')
    setShowAddSubcategory(false)
    setSubCategoriesError('')
  }

  const handleChange = (field, value) => {
    setFormData(prev => {
      const next = { ...prev, [field]: value }
      if (field === 'risk_category' && value !== prev.risk_category) {
        const category = riskCategories.find((row) => row.category_name === value || row.category_code === value)
        const stillValid = subCategories.some(
          (row) => row.category_code === category?.category_code && row.subcategory_name === prev.sub_category
        )
        if (!stillValid) next.sub_category = ''
      }
      return next
    })
    if (errors[field]) {
      setErrors(prev => ({ ...prev, [field]: null }))
    }
  }

  const handleAddTag = () => {
    if (newTag.trim() && !formData.tags.includes(newTag.trim())) {
      handleChange('tags', [...formData.tags, newTag.trim()])
      setNewTag('')
    }
  }

  const handleRemoveTag = (tagToRemove) => {
    handleChange('tags', formData.tags.filter(t => t !== tagToRemove))
  }

  const validateStep = (step) => {
    const newErrors = {}
    
    if (step === 1) {
      if (!formData.risk_title || formData.risk_title.trim().length < 10) {
        newErrors.risk_title = 'Risk title must be at least 10 characters'
      }
      if (!formData.cause_description || formData.cause_description.trim().length < 30) {
        newErrors.cause_description = 'Cause description must be at least 30 characters'
      }
      if (!formData.event_description || formData.event_description.trim().length < 30) {
        newErrors.event_description = 'Event description must be at least 30 characters'
      }
      if (!formData.effect_description || formData.effect_description.trim().length < 30) {
        newErrors.effect_description = 'Effect description must be at least 30 characters'
      }
      if (!formData.risk_category) {
        newErrors.risk_category = 'Risk category is required'
      }
    }
    
    if (step === 2) {
      if (!formData.pre_probability || formData.pre_probability < 1 || formData.pre_probability > 5) {
        newErrors.pre_probability = 'Probability must be between 1 and 5'
      }
      if (!formData.pre_impact || formData.pre_impact < 1 || formData.pre_impact > 5) {
        newErrors.pre_impact = 'Impact must be between 1 and 5'
      }
      const preRange = quantifiedProblem(formData, { percentKey: 'pre_probability_percent', minKey: 'pre_cost_min', mlKey: 'pre_cost_ml', maxKey: 'pre_cost_max' })
      const preDays = quantifiedProblem(formData, { percentKey: 'pre_probability_percent', minKey: 'pre_schedule_days_min', mlKey: 'pre_schedule_days_ml', maxKey: 'pre_schedule_days_max' })
      if (preRange) newErrors.pre_cost_ml = preRange
      if (preDays) newErrors.pre_schedule_days_ml = preDays
    }
    
    if (step === 3) {
      if (!formData.response_category) {
        newErrors.response_category = 'Response category is required'
      }
      // Validate response category matches risk type
      const threatResponses = ['avoid', 'reduce', 'fallback', 'transfer', 'accept', 'share']
      const opportunityResponses = ['exploit', 'enhance', 'share', 'reject']
      
      if (formData.risk_type === 'threat' && !threatResponses.includes(formData.response_category)) {
        newErrors.response_category = 'Response category must be appropriate for threats'
      }
      if (formData.risk_type === 'opportunity' && !opportunityResponses.includes(formData.response_category)) {
        newErrors.response_category = 'Response category must be appropriate for opportunities'
      }
      const postRange = quantifiedProblem(formData, { percentKey: 'post_probability_percent', minKey: 'post_cost_min', mlKey: 'post_cost_ml', maxKey: 'post_cost_max' })
      const postDays = quantifiedProblem(formData, { percentKey: 'post_probability_percent', minKey: 'post_schedule_days_min', mlKey: 'post_schedule_days_ml', maxKey: 'post_schedule_days_max' })
      if (postRange) newErrors.post_cost_ml = postRange
      if (postDays) newErrors.post_schedule_days_ml = postDays
    }
    
    if (step === 4) {
      if (!formData.risk_owner_id) {
        newErrors.risk_owner_id = 'Risk owner is required'
      }
    }
    
    setErrors(newErrors)
    return Object.keys(newErrors).length === 0
  }

  const handleNext = () => {
    if (validateStep(activeStep)) {
      setActiveStep(prev => Math.min(prev + 1, steps.length))
    }
  }

  const handlePrevious = () => {
    setActiveStep(prev => Math.max(prev - 1, 1))
  }

  const calculateRiskScore = () => {
    return formData.pre_probability * formData.pre_impact
  }

  const getRiskLevel = (score) => {
    if (score >= 20) return { level: 'very_high', label: 'Very High', color: 'bg-red-600' }
    if (score >= 12) return { level: 'high', label: 'High', color: 'bg-orange-600' }
    if (score >= 6) return { level: 'medium', label: 'Medium', color: 'bg-yellow-600' }
    if (score >= 3) return { level: 'low', label: 'Low', color: 'bg-green-600' }
    return { level: 'very_low', label: 'Very Low', color: 'bg-gray-600' }
  }

  const handleSubmit = async () => {
    if (risk && isRecordLifecycleLocked(risk.record_status)) {
      return
    }
    if (!validateStep(activeStep)) {
      return
    }

    setSaving(true)
    try {
      const submitData = {
        ...formData,
        risk_register_id: riskRegisterId,
        project_id: projectId,
        pre_cost_impact: formData.pre_cost_ml !== '' && formData.pre_cost_ml != null ? Number(formData.pre_cost_ml) : (formData.pre_cost_impact ? parseFloat(formData.pre_cost_impact) : null),
        pre_schedule_impact_days: formData.pre_schedule_days_ml !== '' && formData.pre_schedule_days_ml != null ? Math.round(Number(formData.pre_schedule_days_ml)) : (formData.pre_schedule_impact_days ? parseInt(formData.pre_schedule_impact_days) : null),
        pre_probability_percent: formData.pre_probability_percent === '' ? null : Number(formData.pre_probability_percent),
        pre_cost_min: blankNumber(formData.pre_cost_min),
        pre_cost_ml: blankNumber(formData.pre_cost_ml),
        pre_cost_max: blankNumber(formData.pre_cost_max),
        pre_schedule_days_min: blankNumber(formData.pre_schedule_days_min),
        pre_schedule_days_ml: blankNumber(formData.pre_schedule_days_ml),
        pre_schedule_days_max: blankNumber(formData.pre_schedule_days_max),
        post_probability: formData.post_probability || null,
        post_probability_percent: formData.post_probability_percent === '' ? null : Number(formData.post_probability_percent),
        post_cost_impact: blankNumber(formData.post_cost_ml ?? formData.post_cost_impact),
        post_schedule_impact_days: formData.post_schedule_days_ml === '' || formData.post_schedule_days_ml == null ? null : Math.round(Number(formData.post_schedule_days_ml)),
        post_cost_min: blankNumber(formData.post_cost_min),
        post_cost_ml: blankNumber(formData.post_cost_ml),
        post_cost_max: blankNumber(formData.post_cost_max),
        post_schedule_days_min: blankNumber(formData.post_schedule_days_min),
        post_schedule_days_ml: blankNumber(formData.post_schedule_days_ml),
        post_schedule_days_max: blankNumber(formData.post_schedule_days_max),
        impact_distribution: formData.impact_distribution || 'triangular',
        qra_group_id: formData.qra_group_id || null,
        proximity_date: formData.proximity_date || null,
        related_product_id: formData.related_product_id || null,
        escalated_from_issue_id: formData.escalated_from_issue_id || null,
        risk_author_id: formData.risk_author_id || null,
        risk_owner_id: formData.risk_owner_id || null,
        risk_actionee_id: formData.risk_actionee_id || null,
        status: risk?.status || 'identified'
      }

      let result
      if (risk) {
        result = await updateRisk(risk.id, submitData)
      } else {
        result = await createRisk(submitData)
      }

      if (result.success) {
        if (!risk && lessonPrefill && result.data?.id) {
          try {
            await acceptLesson(platformDb, projectRef || projectId, lessonPrefill.lesson_ref, result.data.id)
          } catch (linkError) {
            console.error('Risk saved; linking it to the lesson failed:', linkError)
          }
        }
        onSave(result.data)
      } else {
        alert('Error: ' + (result.error || 'Failed to save risk'))
      }
    } catch (error) {
      console.error('Error saving risk:', error)
      alert('Error: ' + error.message)
    } finally {
      setSaving(false)
    }
  }

  const renderStepContent = () => {
    const riskScore = calculateRiskScore()
    const riskLevel = getRiskLevel(riskScore)
    const selectedCategory = riskCategories.find((row) => row.category_name === formData.risk_category || row.category_code === formData.risk_category)
    const openSimilarRisk = (risk) => navigate(location.pathname.startsWith('/simulator') ? `/simulator/practice-risk-register/${risk.id}` : `/platform/risks/${risk.id}`)

    switch (activeStep) {
      case 1:
        return (
          <div className="space-y-6">
            <div>
              <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
                Risk Description (Cause → Event → Effect)
              </h3>
              <p className="text-sm text-gray-600 dark:text-gray-400 mb-6">
                Describe the risk using a structured approach: what could cause it, what the event would be, and what the effect would be.
              </p>
            </div>

            <div>
              <FieldLabelWithHelp helpKey="public.risks.risk_title" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2" required>
                Risk Title * <span className="text-xs text-gray-500 dark:text-gray-400">(Brief summary, min 10 characters)</span>
              </FieldLabelWithHelp>
              <input
                type="text"
                value={formData.risk_title}
                onChange={(e) => handleChange('risk_title', e.target.value)}
                className={`w-full px-3 py-2 border rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white ${
                  errors.risk_title ? 'border-red-500' : 'border-gray-300 dark:border-gray-600'
                }`}
                placeholder="e.g., Key vendor may not deliver on time"
              />
              <SimilarRiskPanel names={[]} risks={titleSimilarRisks} onOpenRisk={openSimilarRisk} />
              {errors.risk_title && <p className="text-sm text-red-600 mt-1">{errors.risk_title}</p>}
            </div>

            <div className="flex gap-4">
              <div className="flex-1">
                <FieldLabelWithHelp helpKey="public.risks.risk_type" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2" required>
                  Risk Type *
                </FieldLabelWithHelp>
                <div className="flex gap-4">
                  <label data-help="exempt" className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="risk_type"
                      value="threat"
                      checked={formData.risk_type === 'threat'}
                      onChange={(e) => handleChange('risk_type', e.target.value)}
                      className="w-4 h-4 text-red-600"
                    />
                    <span className="text-sm">Threat (Negative)</span>
                  </label>
                  <label data-help="exempt" className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="risk_type"
                      value="opportunity"
                      checked={formData.risk_type === 'opportunity'}
                      onChange={(e) => handleChange('risk_type', e.target.value)}
                      className="w-4 h-4 text-green-600"
                    />
                    <span className="text-sm">Opportunity (Positive)</span>
                  </label>
                </div>
              </div>
              <div className="flex-1">
                <FieldLabelWithHelp helpKey="public.risks.risk_category" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2" required>
                  Category *
                </FieldLabelWithHelp>
                <select
                  value={selectedCategory ? selectedCategory.category_name : formData.risk_category}
                  onChange={(e) => handleChange('risk_category', e.target.value)}
                  className={`w-full px-3 py-2 border rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white ${
                    errors.risk_category ? 'border-red-500' : 'border-gray-300 dark:border-gray-600'
                  }`}
                >
                  <option value="">Select Category</option>
                  {formData.risk_category && !selectedCategory && (
                    <option value={formData.risk_category}>{formData.risk_category}</option>
                  )}
                  {riskCategories.map((row) => (
                    <option key={row.id} value={row.category_name}>{row.category_name}</option>
                  ))}
                </select>
                {canAddCatalogue && (
                  <button type="button" className="mt-2 text-sm font-medium text-blue-700 hover:underline dark:text-blue-300" onClick={() => setShowAddCategory((open) => !open)}>
                    Add category
                  </button>
                )}
                {showAddCategory && (
                  <div className="mt-2">
                    <div className="flex gap-2">
                      <input
                        value={draftCategory}
                        onChange={(e) => setDraftCategory(e.target.value)}
                        placeholder="New category name"
                        maxLength={100}
                        className="flex-1 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                      />
                      <button type="button" onClick={saveDraftCategory} className="px-3 py-2 bg-blue-600 text-white rounded-lg">Save</button>
                    </div>
                    <SimilarRiskPanel
                      names={draftSimilarNames}
                      risks={draftSimilarRisks}
                      onPickName={(item) => { handleChange('risk_category', item.name); setShowAddCategory(false); setDraftCategory('') }}
                      onOpenRisk={openSimilarRisk}
                    />
                  </div>
                )}
                {errors.risk_category && <p className="text-sm text-red-600 mt-1">{errors.risk_category}</p>}
              </div>
            </div>

            <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg p-4">
              <h4 className="font-medium text-blue-900 dark:text-blue-300 mb-3">CAUSE: Because of...</h4>
              <textarea
                value={formData.cause_description}
                onChange={(e) => handleChange('cause_description', e.target.value)}
                rows={4}
                className={`w-full px-3 py-2 border rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white ${
                  errors.cause_description ? 'border-red-500' : 'border-blue-300 dark:border-blue-700'
                }`}
                placeholder="What could cause this risk? e.g., Vendor has resource constraints and competing priorities..."
              />
              {errors.cause_description && <p className="text-sm text-red-600 mt-1">{errors.cause_description}</p>}
            </div>

            <div className="bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-800 rounded-lg p-4">
              <h4 className="font-medium text-yellow-900 dark:text-yellow-300 mb-3">EVENT: There is a risk that...</h4>
              <textarea
                value={formData.event_description}
                onChange={(e) => handleChange('event_description', e.target.value)}
                rows={4}
                className={`w-full px-3 py-2 border rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white ${
                  errors.event_description ? 'border-red-500' : 'border-yellow-300 dark:border-yellow-700'
                }`}
                placeholder="The risk event itself. e.g., The vendor may fail to deliver the critical component by the agreed date..."
              />
              {errors.event_description && <p className="text-sm text-red-600 mt-1">{errors.event_description}</p>}
            </div>

            <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-4">
              <h4 className="font-medium text-red-900 dark:text-red-300 mb-3">EFFECT: Which would result in...</h4>
              <textarea
                value={formData.effect_description}
                onChange={(e) => handleChange('effect_description', e.target.value)}
                rows={4}
                className={`w-full px-3 py-2 border rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white ${
                  errors.effect_description ? 'border-red-500' : 'border-red-300 dark:border-red-700'
                }`}
                placeholder="Impact if risk occurs. e.g., 3-week delay to Phase 2 and additional costs of $50,000..."
              />
              {errors.effect_description && <p className="text-sm text-red-600 mt-1">{errors.effect_description}</p>}
            </div>

            <div>
              <FieldLabelWithHelp helpKey="public.risks.sub_category" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Sub-Category
              </FieldLabelWithHelp>
              <select
                value={formData.sub_category}
                onChange={(e) => handleChange('sub_category', e.target.value)}
                disabled={!formData.risk_category}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white disabled:opacity-60"
              >
                <option value="">
                  {formData.risk_category ? 'Select sub-category' : 'Select a category first'}
                </option>
                {formData.sub_category && !subCategories.some(
                  (row) => row.category_code === selectedCategory?.category_code && row.subcategory_name === formData.sub_category
                ) && (
                  <option value={formData.sub_category}>{formData.sub_category}</option>
                )}
                {subCategories
                  .filter((row) => row.category_code === selectedCategory?.category_code)
                  .map((row) => (
                    <option key={row.id || `${row.category_code}-${row.subcategory_name}`} value={row.subcategory_name}>
                      {row.subcategory_name}
                    </option>
                  ))}
              </select>
              {canAddCatalogue && selectedCategory && (
                <button type="button" className="mt-2 text-sm font-medium text-blue-700 hover:underline dark:text-blue-300" onClick={() => setShowAddSubcategory((open) => !open)}>
                  Add sub-category
                </button>
              )}
              {showAddSubcategory && selectedCategory && (
                <div className="mt-2">
                  <div className="flex gap-2">
                    <input
                      value={draftSubcategory}
                      onChange={(e) => setDraftSubcategory(e.target.value)}
                      placeholder="New sub-category name"
                      maxLength={100}
                      className="flex-1 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                    />
                    <button type="button" onClick={saveDraftSubcategory} className="px-3 py-2 bg-blue-600 text-white rounded-lg">Save</button>
                  </div>
                  <SimilarRiskPanel
                    names={draftSimilarNames}
                    risks={draftSimilarRisks}
                    onPickName={(item) => { handleChange('sub_category', item.name); setShowAddSubcategory(false); setDraftSubcategory('') }}
                    onOpenRisk={openSimilarRisk}
                  />
                </div>
              )}
              {subCategoriesError && (
                <p className="text-sm text-red-600 mt-1">{subCategoriesError}</p>
              )}
            </div>

            <div>
              <FieldLabelWithHelp helpKey="public.risks.tags" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Tags
              </FieldLabelWithHelp>
              <div className="flex gap-2 mb-2">
                <input
                  type="text"
                  value={newTag}
                  onChange={(e) => setNewTag(e.target.value)}
                  onKeyPress={(e) => e.key === 'Enter' && (e.preventDefault(), handleAddTag())}
                  placeholder="Add tag..."
                  className="flex-1 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                />
                <button
                  type="button"
                  onClick={handleAddTag}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg"
                >
                  Add
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {formData.tags.map((tag, index) => (
                  <span
                    key={index}
                    className="inline-flex items-center gap-1 px-2 py-1 bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 rounded text-sm"
                  >
                    {tag}
                    <button
                      type="button"
                      onClick={() => handleRemoveTag(tag)}
                      className="text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            </div>
          </div>
        )

      case 2:
        return (
          <div className="space-y-6">
            <div>
              <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-2">
                Pre-Response Assessment (Inherent Risk)
              </h3>
              <p className="text-sm text-gray-600 dark:text-gray-400 mb-6">
                Assess the risk before any response actions are taken.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="bg-gray-50 dark:bg-gray-700 rounded-lg p-4">
                <FieldLabelWithHelp helpKey="public.risks.pre_probability" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-3" required>
                  Probability (1-5) *
                </FieldLabelWithHelp>
                <div className="flex items-center gap-3 mb-3">
                  <input
                    type="range"
                    min="1"
                    max="5"
                    value={formData.pre_probability}
                    onChange={(e) => handleChange('pre_probability', parseInt(e.target.value))}
                    className="flex-1"
                  />
                  <span className="text-2xl font-bold text-gray-900 dark:text-white w-12 text-center">
                    {formData.pre_probability}
                  </span>
                </div>
                <p className="text-xs text-gray-500 dark:text-gray-400 mb-3">
                  1=Very Low, 2=Low, 3=Medium, 4=High, 5=Very High
                </p>
                <textarea
                  value={formData.pre_probability_rationale}
                  onChange={(e) => handleChange('pre_probability_rationale', e.target.value)}
                  rows={3}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-white text-sm"
                  placeholder="Rationale for probability assessment..."
                />
                {errors.pre_probability && <p className="text-sm text-red-600 mt-1">{errors.pre_probability}</p>}
              </div>

              <div className="bg-gray-50 dark:bg-gray-700 rounded-lg p-4">
                <FieldLabelWithHelp helpKey="public.risks.pre_impact" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-3" required>
                  Impact (1-5) *
                </FieldLabelWithHelp>
                <div className="flex items-center gap-3 mb-3">
                  <input
                    type="range"
                    min="1"
                    max="5"
                    value={formData.pre_impact}
                    onChange={(e) => handleChange('pre_impact', parseInt(e.target.value))}
                    className="flex-1"
                  />
                  <span className="text-2xl font-bold text-gray-900 dark:text-white w-12 text-center">
                    {formData.pre_impact}
                  </span>
                </div>
                <p className="text-xs text-gray-500 dark:text-gray-400 mb-3">
                  1=Very Low, 2=Low, 3=Medium, 4=High, 5=Very High
                </p>
                <textarea
                  value={formData.pre_impact_rationale}
                  onChange={(e) => handleChange('pre_impact_rationale', e.target.value)}
                  rows={3}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-white text-sm"
                  placeholder="Rationale for impact assessment..."
                />
                {errors.pre_impact && <p className="text-sm text-red-600 mt-1">{errors.pre_impact}</p>}
              </div>
            </div>

            <div className="bg-white dark:bg-gray-800 rounded-lg p-4 border-2 border-gray-200 dark:border-gray-700">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <span className="text-sm text-gray-600 dark:text-gray-400">Expected Value:</span>
                  <p className="text-2xl font-bold text-gray-900 dark:text-white">{riskScore}</p>
                </div>
                <div>
                  <span className="text-sm text-gray-600 dark:text-gray-400">Risk Level:</span>
                  <p className={`text-xl font-semibold ${riskLevel.color} text-white px-3 py-1 rounded inline-block mt-1`}>
                    {riskLevel.label}
                  </p>
                </div>
                <div>
                  <span className="text-sm text-gray-600 dark:text-gray-400">Calculation:</span>
                  <p className="text-sm text-gray-900 dark:text-white mt-1">
                    {formData.pre_probability} × {formData.pre_impact} = {riskScore}
                  </p>
                </div>
              </div>
            </div>

            <QuantifiedRiskFields prefix="pre" values={formData} onChange={handleChange} helpTable="public.risks" projectId={projectId} db={platformDb} />
            {errors.pre_cost_ml && <p className="text-sm text-red-600">{errors.pre_cost_ml}</p>}
            {errors.pre_schedule_days_ml && <p className="text-sm text-red-600">{errors.pre_schedule_days_ml}</p>}
          </div>
        )

      case 3:
        const threatResponses = [
          { value: 'avoid', label: 'Avoid - Change plan to eliminate threat' },
          { value: 'reduce', label: 'Reduce - Take action to reduce probability/impact' },
          { value: 'fallback', label: 'Fallback - Have contingency plan' },
          { value: 'transfer', label: 'Transfer - Pass to third party' },
          { value: 'accept', label: 'Accept - Acknowledge and monitor' },
          { value: 'share', label: 'Share - Share with another party' }
        ]
        
        const opportunityResponses = [
          { value: 'exploit', label: 'Exploit - Ensure opportunity is realized' },
          { value: 'enhance', label: 'Enhance - Increase probability/positive impact' },
          { value: 'share', label: 'Share - Share with party better able to capture' },
          { value: 'reject', label: 'Reject - Choose not to pursue' }
        ]
        
        const responseOptions = formData.risk_type === 'threat' ? threatResponses : opportunityResponses

        return (
          <div className="space-y-6">
            <div>
              <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-2">
                Proximity & Response Strategy
              </h3>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <FieldLabelWithHelp helpKey="public.risks.proximity" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2" required>
                  Proximity *
                </FieldLabelWithHelp>
                <select
                  value={formData.proximity}
                  onChange={(e) => handleChange('proximity', e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                >
                  <option value="imminent">Imminent</option>
                  <option value="within_stage">Within Stage</option>
                  <option value="within_project">Within Project</option>
                  <option value="beyond_project">Beyond Project</option>
                </select>
              </div>
              <div>
                <FieldLabelWithHelp helpKey="public.risks.proximity_date" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Proximity Date
                </FieldLabelWithHelp>
                <RegionalDateInput eventStyle
                  value={formData.proximity_date}
                  onChange={(e) => handleChange('proximity_date', e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                />
              </div>
            </div>

            {formData.proximity_notes && (
              <div>
                <FieldLabelWithHelp helpKey="public.risks.proximity_notes" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Proximity Notes
                </FieldLabelWithHelp>
                <textarea
                  value={formData.proximity_notes}
                  onChange={(e) => handleChange('proximity_notes', e.target.value)}
                  rows={2}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                />
              </div>
            )}

            <div>
              <FieldLabelWithHelp helpKey="public.risks.response_category" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2" required>
                Response Category * <span className="text-xs text-gray-500 dark:text-gray-400">({formData.risk_type === 'threat' ? 'Threat responses' : 'Opportunity responses'})</span>
              </FieldLabelWithHelp>
              <select
                value={formData.response_category}
                onChange={(e) => handleChange('response_category', e.target.value)}
                className={`w-full px-3 py-2 border rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white ${
                  errors.response_category ? 'border-red-500' : 'border-gray-300 dark:border-gray-600'
                }`}
              >
                <option value="">Select Response Category</option>
                {responseOptions.map(opt => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
              {errors.response_category && <p className="text-sm text-red-600 mt-1">{errors.response_category}</p>}
            </div>

            <div>
              <FieldLabelWithHelp helpKey="public.risks.response_strategy" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Response Strategy Description
              </FieldLabelWithHelp>
              <textarea
                value={formData.response_strategy}
                onChange={(e) => handleChange('response_strategy', e.target.value)}
                rows={4}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                placeholder="Describe the overall response strategy..."
              />
            </div>

            {(formData.response_category === 'fallback' || formData.response_category === 'reduce') && (
              <>
                <div>
                  <FieldLabelWithHelp helpKey="public.risks.contingency_plan" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                    Contingency Plan
                  </FieldLabelWithHelp>
                  <textarea
                    value={formData.contingency_plan}
                    onChange={(e) => handleChange('contingency_plan', e.target.value)}
                    rows={3}
                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                    placeholder="Describe contingency/fallback actions..."
                  />
                </div>
                <div>
                  <FieldLabelWithHelp helpKey="public.risks.trigger_conditions" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                    Trigger Conditions
                  </FieldLabelWithHelp>
                  <textarea
                    value={formData.trigger_conditions}
                    onChange={(e) => handleChange('trigger_conditions', e.target.value)}
                    rows={2}
                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                    placeholder="When to activate contingency plan..."
                  />
                </div>
              </>
            )}
            <div className="border-t border-gray-200 dark:border-gray-700 pt-4">
              <h4 className="text-base font-semibold text-gray-900 dark:text-white mb-3">After the response</h4>
              <QuantifiedRiskFields prefix="post" values={formData} onChange={handleChange} helpTable="public.risks" showShape={false} />
              {errors.post_cost_ml && <p className="text-sm text-red-600 mt-2">{errors.post_cost_ml}</p>}
              {errors.post_schedule_days_ml && <p className="text-sm text-red-600">{errors.post_schedule_days_ml}</p>}
            </div>
          </div>
        )

      case 4:
        return (
          <div className="space-y-6">
            <div>
              <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-2">
                Risk Ownership & Responsibility
              </h3>
              <p className="text-sm text-gray-600 dark:text-gray-400 mb-6">
                Define who raised the risk, who owns it, and who will implement responses.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <FieldLabelWithHelp helpKey="public.risks.date_registered" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2" required>
                  Date Registered *
                </FieldLabelWithHelp>
                <RegionalDateInput eventStyle
                  value={formData.date_registered}
                  onChange={(e) => handleChange('date_registered', e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                />
              </div>
              <div>
                <FieldLabelWithHelp helpKey="public.risks.risk_author_id" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2" required listOptions={false}>
                  Risk Author (Who raised it) *
                </FieldLabelWithHelp>
                <select
                  value={formData.risk_author_id}
                  onChange={(e) => handleChange('risk_author_id', e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                >
                  <option value="">Select Author</option>
                  {teamMembers.map(member => (
                    <option key={member.id} value={member.id}>
                      {member.full_name || member.email}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <FieldLabelWithHelp helpKey="public.risks.risk_owner_id" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2" listOptions={false}>
                  Risk Owner (Who manages it) * <span className="text-xs text-gray-500 dark:text-gray-400">Required</span>
                </FieldLabelWithHelp>
                <select
                  value={formData.risk_owner_id}
                  onChange={(e) => handleChange('risk_owner_id', e.target.value)}
                  className={`w-full px-3 py-2 border rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white ${
                    errors.risk_owner_id ? 'border-red-500' : 'border-gray-300 dark:border-gray-600'
                  }`}
                >
                  <option value="">Select Owner</option>
                  {teamMembers.map(member => (
                    <option key={member.id} value={member.id}>
                      {member.full_name || member.email}
                    </option>
                  ))}
                </select>
                {errors.risk_owner_id && <p className="text-sm text-red-600 mt-1">{errors.risk_owner_id}</p>}
              </div>
              <div>
                <FieldLabelWithHelp helpKey="public.risks.risk_actionee_id" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2" listOptions={false}>
                  Risk Actionee (Who implements response) <span className="text-xs text-gray-500 dark:text-gray-400">Optional</span>
                </FieldLabelWithHelp>
                <select
                  value={formData.risk_actionee_id}
                  onChange={(e) => handleChange('risk_actionee_id', e.target.value)}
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
            </div>
          </div>
        )

      case 5:
        return (
          <div className="space-y-6">
            <div>
              <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
                Review Risk Information
              </h3>
            </div>

            <div className="bg-gray-50 dark:bg-gray-700 rounded-lg p-4 space-y-4">
              <div>
                <h4 className="font-medium text-gray-900 dark:text-white mb-2">Risk Summary</h4>
                <p className="text-sm text-gray-700 dark:text-gray-300">
                  <strong>Title:</strong> {formData.risk_title || 'Not set'}
                </p>
                <p className="text-sm text-gray-700 dark:text-gray-300">
                  <strong>Type:</strong> {formData.risk_type === 'threat' ? 'Threat' : 'Opportunity'}
                </p>
                <p className="text-sm text-gray-700 dark:text-gray-300">
                  <strong>Category:</strong> {formData.risk_category || 'Not set'}
                </p>
              </div>

              <div>
                <h4 className="font-medium text-gray-900 dark:text-white mb-2">Assessment</h4>
                <p className="text-sm text-gray-700 dark:text-gray-300">
                  <strong>Pre-Response:</strong> P={formData.pre_probability}, I={formData.pre_impact}, Score={calculateRiskScore()} ({getRiskLevel(calculateRiskScore()).label})
                </p>
                <p className="text-sm text-gray-700 dark:text-gray-300">
                  <strong>Response:</strong> {formData.response_category || 'Not set'}
                </p>
                <p className="text-sm text-gray-700 dark:text-gray-300">
                  <strong>Proximity:</strong> {formData.proximity ? formData.proximity.replace('_', ' ') : 'Not set'}
                </p>
              </div>

              <div>
                <h4 className="font-medium text-gray-900 dark:text-white mb-2">Ownership</h4>
                <p className="text-sm text-gray-700 dark:text-gray-300">
                  <strong>Author:</strong> {teamMembers.find(m => m.id === formData.risk_author_id)?.full_name || 'Not set'}
                </p>
                <p className="text-sm text-gray-700 dark:text-gray-300">
                  <strong>Owner:</strong> {teamMembers.find(m => m.id === formData.risk_owner_id)?.full_name || 'Not set'}
                </p>
                {formData.risk_actionee_id && (
                  <p className="text-sm text-gray-700 dark:text-gray-300">
                    <strong>Actionee:</strong> {teamMembers.find(m => m.id === formData.risk_actionee_id)?.full_name}
                  </p>
                )}
              </div>
            </div>

            <div className="bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-800 rounded-lg p-4">
              <div className="flex items-start gap-2">
                <AlertTriangle className="h-5 w-5 text-yellow-600 flex-shrink-0 mt-0.5" />
                <div className="flex-1">
                  <p className="text-sm font-medium text-yellow-800 dark:text-yellow-300 mb-1">
                    Note: Response actions can be added after saving the risk
                  </p>
                  <p className="text-xs text-yellow-700 dark:text-yellow-400">
                    You can add detailed response actions, track their status, and update post-response assessment in the risk detail view.
                  </p>
                </div>
              </div>
            </div>
          </div>
        )

      default:
        return null
    }
  }

  return (
    <FormSurface
      variant={variant}
      title={risk ? 'Edit Risk' : 'Create Risk'}
      subtitle={`Step ${activeStep} of ${steps.length}: ${steps.find((s) => s.id === activeStep)?.title}`}
      icon={AlertTriangle}
      onClose={onCancel}
    >
      <div className="px-6 pt-4">
        <DetailAuditTabList activeTab={formTab} onChange={setFormTab} detailsLabel="Edit" auditLabel="Audit details" />
      </div>

      {formTab === 'audit' && (
        <div className="p-6">
          {!risk?.id ? (
            <p className="text-sm text-gray-500 dark:text-gray-400">Audit details appear after this risk is saved.</p>
          ) : (
            <AuditDetailsPanel description="Who created or changed this risk, and how it is classified.">
              <AuditCard title="Identity" description="How this risk is labelled and tracked.">
                <AuditField label="Title" value={formData.risk_title || risk.risk_title} />
                <AuditField label="Type" value={humanizeAuditToken(formData.risk_type || risk.risk_type)} />
                <AuditField label="Status" value={humanizeAuditToken(risk.status)} />
                <AuditField label="Record status" value={humanizeAuditToken(risk.record_status)} />
              </AuditCard>
              <AuditCard title="Classification" description="Where this risk sits.">
                <AuditField label="Category" value={humanizeAuditToken(formData.risk_category || risk.risk_category)} />
                <AuditField label="Response category" value={humanizeAuditToken(formData.response_category || risk.response_category)} />
                <AuditField label="Author" value={teamMembers.find((m) => m.id === (formData.risk_author_id || risk.risk_author_id))?.full_name} />
                <AuditField label="Owner" value={teamMembers.find((m) => m.id === (formData.risk_owner_id || risk.risk_owner_id))?.full_name} />
                <AuditField label="Actionee" value={teamMembers.find((m) => m.id === (formData.risk_actionee_id || risk.risk_actionee_id))?.full_name} />
              </AuditCard>
              <AuditCard title="Record history" description="When this risk was created and last changed.">
                <AuditField label="Created by" value={risk.created_by ? auditUserLabels[risk.created_by] || null : null} />
                <AuditTimestampPair dateLabel="Created at" value={risk.created_at} />
                <AuditField label="Updated by" value={risk.updated_by ? auditUserLabels[risk.updated_by] || null : null} />
                <AuditTimestampPair dateLabel="Last updated" value={risk.updated_at} />
                <AuditTimestampPair dateLabel="Date registered" value={risk.date_registered || formData.date_registered} />
                <AuditTimestampPair dateLabel="Proximity date" value={risk.proximity_date || formData.proximity_date} />
              </AuditCard>
            </AuditDetailsPanel>
          )}
        </div>
      )}

      {formTab === 'wizard' && !risk && lessonPrefill && (
        <div className="mx-6 mt-4 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-900/20 p-3 text-sm text-gray-900 dark:text-gray-100 space-y-2">
          <p>
            Filled from the lesson <strong>{lessonPrefill.title}</strong>
            {lessonPrefill.source_project_name ? <> on <em>{lessonPrefill.source_project_name}</em></> : null}. Check each field before saving.
          </p>
          {aiError && <p role="alert" className="text-red-700 dark:text-red-300">{aiError}</p>}
          <ImproveWordingButton
            values={formData}
            onResult={(wording) => { setAiError(''); setFormData((prev) => applyAiWording(prev, wording, 'platform')) }}
            onError={setAiError}
          />
        </div>
      )}

      {formTab === 'wizard' && (
      <RecordLifecycleFieldLock recordStatus={risk?.record_status}>
        {/* Progress Bar */}
        <div className="px-6 py-4 border-b border-gray-200 dark:border-gray-700">
          <div className="flex items-center justify-between mb-2">
            {steps.map((step, index) => (
              <div key={step.id} className="flex items-center flex-1">
                <div className="flex flex-col items-center flex-1">
                  <div
                    className={`w-10 h-10 rounded-full flex items-center justify-center ${
                      activeStep === step.id
                        ? 'bg-blue-600 text-white'
                        : activeStep > step.id
                        ? 'bg-green-700 text-white'
                        : 'bg-gray-200 dark:bg-gray-700 text-gray-500 dark:text-gray-300'
                    }`}
                  >
                    {activeStep > step.id ? (
                      <CheckCircle className="h-5 w-5" />
                    ) : (
                      <step.icon className="h-5 w-5" />
                    )}
                  </div>
                  <span className="text-xs text-center mt-1 text-gray-600 dark:text-gray-400">
                    {step.title}
                  </span>
                </div>
                {index < steps.length - 1 && (
                  <div
                    className={`h-1 flex-1 mx-2 ${
                      activeStep > step.id ? 'bg-green-600' : 'bg-gray-200 dark:bg-gray-700'
                    }`}
                  />
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Content */}
        <div className="p-6">
          {renderStepContent()}
          {risk?.id && accountId && projectId && (
            <InheritedRiskRegisterFields
              db={platformDb}
              accountId={accountId}
              projectId={projectId}
              riskId={risk.id}
              mode={isRecordLifecycleLocked(risk?.record_status) ? 'view' : 'edit'}
            />
          )}
        </div>

        {/* Footer */}
        <div className="sticky bottom-0 bg-white dark:bg-gray-800 border-t border-gray-200 dark:border-gray-700 px-6 py-4 flex items-center justify-between">
          <button
            type="button"
            onClick={handlePrevious}
            disabled={activeStep === 1}
            className="px-4 py-2 border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
          >
            <ArrowLeft className="h-4 w-4" />
            Previous
          </button>

          {activeStep < steps.length ? (
            <button
              type="button"
              onClick={handleNext}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg flex items-center gap-2"
            >
              Next
              <ArrowRight className="h-4 w-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSubmit}
              disabled={saving}
              className="px-4 py-2 bg-green-700 hover:bg-green-800 text-white rounded-lg flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Save className="h-4 w-4" />
              {saving ? 'Saving...' : risk ? 'Update Risk' : 'Create Risk'}
            </button>
          )}
        </div>
      </RecordLifecycleFieldLock>
      )}
    </FormSurface>
  )
}

// v1345 slice 4: field help for this component (public.risks.<column>). It carries its own scope,
// so every page that renders it shows the help.
const HELP_KEYS = [
  'risk_title', 'risk_type', 'risk_category', 'sub_category', 'tags', 'pre_probability', 'pre_impact',
  'pre_cost_impact', 'pre_schedule_impact_days', 'proximity', 'proximity_date', 'proximity_notes',
  'response_category', 'response_strategy', 'contingency_plan', 'trigger_conditions', 'date_registered',
  'risk_author_id', 'risk_owner_id', 'risk_actionee_id',
  'pre_probability_percent', 'post_probability_percent',
  'pre_cost_min', 'pre_cost_ml', 'pre_cost_max', 'post_cost_min', 'post_cost_ml', 'post_cost_max',
  'pre_schedule_days_min', 'pre_schedule_days_ml', 'pre_schedule_days_max',
  'post_schedule_days_min', 'post_schedule_days_ml', 'post_schedule_days_max',
  'impact_distribution', 'qra_group_id',
].map((name) => `public.risks.${name}`)

function blankNumber(value) {
  if (value == null || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

export default function EnhancedRiskForm(props) {
  return (
    <FieldHelpScope helpKeys={HELP_KEYS}>
      <EnhancedRiskFormBody {...props} />
    </FieldHelpScope>
  )
}
