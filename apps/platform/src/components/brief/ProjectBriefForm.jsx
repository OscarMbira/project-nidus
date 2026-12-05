/**
 * Project Brief Form Component
 * Tabs aligned to the standard Project Brief contents (definition through references).
 * Audit details tab retained (system-wide record CRUD rule).
 */

import { useState, useEffect } from 'react'
import { HoldButton } from '../shared-app/HoldButton'
import { platformDb } from '@nidus/supabase'
import DetailAuditTabList from '@nidus/ui/DetailAuditTabList'
import AuditDetailsPanel from '@nidus/ui/AuditDetailsPanel'
import AuditCard from '@nidus/ui/AuditCard'
import AuditField from '@nidus/ui/AuditField'
import AuditTimestampPair from '@nidus/ui/AuditTimestampPair'
import { humanizeAuditToken, resolveAuditUserLabels } from '@nidus/shared/utils/auditDisplayUtils'
import BriefMetadataSection from './BriefMetadataSection'
import ProjectDefinitionSection from './ProjectDefinitionSection'
import ScopeSection from './ScopeSection'
import TolerancesSection from './TolerancesSection'
import StakeholdersSection from './StakeholdersSection'
import InterfacesSection from './InterfacesSection'
import OutlineBusinessCaseSection from './OutlineBusinessCaseSection'
import ProductDescriptionSection from './ProductDescriptionSection'
import ProductQualitySection from './ProductQualitySection'
import ProjectApproachSection from './ProjectApproachSection'
import TeamStructureSection from './TeamStructureSection'
import RoleDescriptionsSection from './RoleDescriptionsSection'
import ReferencesSection from './ReferencesSection'
import BriefCompletionProgress from './BriefCompletionProgress'
import ProjectMilestonesSummary from '@nidus/ui/ProjectMilestonesSummary'
import { listMilestones } from '../../services/milestoneService'
import RecordCustomFields from '../shared-app/RecordCustomFields'
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import FillFromFilePanel from '@nidus/ui/migration/FillFromFilePanel.jsx'
import { ENTITY_CATALOG } from '@nidus/shared/bulkImport'

// v1345 slice 3: help keys for every brief section (public.<table>.<column>).
const BRIEF_HELP_KEYS = [
  ...[
    'brief_reference', 'version_number', 'document_ref', 'release', 'created_date', 'author_id', 'owner_id',
    'client_id', 'background', 'project_objectives', 'desired_outcomes', 'project_scope', 'scope_exclusions',
    'constraints', 'assumptions', 'users_and_interested_parties', 'interfaces',
    'outline_business_case_summary', 'business_option_selected', 'dis_benefits_included',
    'dis_benefits_description', 'customer_quality_expectations', 'user_acceptance_criteria',
    'operations_maintenance_criteria', 'project_approach_description', 'solution_type', 'delivery_approach',
    'development_approach', 'operational_environment', 'approach_justification', 'team_structure_description',
  ].map((name) => `public.project_briefs.${name}`),
  ...[
    'tolerance_type', 'escalation_required', 'tolerance_description', 'lower_limit', 'upper_limit',
    'absolute_value', 'notes',
  ].map((name) => `public.brief_tolerances.${name}`),
  ...[
    'product_name', 'is_main_product', 'product_description', 'purpose', 'composition', 'derivation',
    'quality_criteria', 'quality_tolerance', 'quality_method', 'format_presentation',
  ].map((name) => `public.brief_product_descriptions.${name}`),
  ...[
    'role_name', 'role_category', 'role_description', 'key_responsibilities', 'authority_level',
    'reporting_to', 'required_skills', 'required_experience', 'time_commitment', 'assigned_to_user_id',
    'is_mandatory',
  ].map((name) => `public.brief_role_descriptions.${name}`),
  ...[
    'reference_type', 'reference_title', 'reference_description', 'reference_url',
  ].map((name) => `public.brief_references.${name}`),
  ...[
    'recipient_id', 'recipient_name', 'recipient_title', 'version_distributed',
  ].map((name) => `public.brief_distribution.${name}`),
]

/** Canonical Project Brief sections — matches the approved brief outline. */
const BRIEF_CONTENT_TABS = [
  { id: 'metadata', label: 'Document metadata' },
  { id: 'definition', label: 'Project definition' },
  { id: 'scope', label: 'Scope & exclusions' },
  { id: 'tolerances', label: 'Project tolerances' },
  { id: 'stakeholders', label: 'Interested parties' },
  { id: 'interfaces', label: 'Interfaces' },
  { id: 'business-case', label: 'Outline business case' },
  { id: 'products', label: 'Product description' },
  { id: 'approach', label: 'Project approach' },
  { id: 'milestones', label: 'Milestones' }, // v1344 A5: from the Milestones register
  { id: 'team', label: 'Team structure' },
  { id: 'roles', label: 'Role descriptions' },
  { id: 'references', label: 'References' },
]

export default function ProjectBriefForm({
  formData,
  onChange,
  errors = {},
  readOnly = false,
  onSave,
  onSaveDraft,
  onSubmit,
  onHoldComplete,
  saving = false,
  showHoldButton = true,
  documentMode = 'brief', // 'brief' | 'charter' — selects the custom-fields screen
}) {
  const [activeTab, setActiveTab] = useState('metadata')
  const [auditUserLabels, setAuditUserLabels] = useState({})

  useEffect(() => {
    if (activeTab !== 'audit' || !formData?.id) return
    let cancelled = false
    ;(async () => {
      const labels = await resolveAuditUserLabels(platformDb, [
        formData.created_by,
        formData.updated_by,
      ])
      if (!cancelled) setAuditUserLabels(labels || {})
    })()
    return () => { cancelled = true }
  }, [activeTab, formData?.id, formData?.created_by, formData?.updated_by])

  const renderTabContent = () => {
    switch (activeTab) {
      case 'metadata':
        return <BriefMetadataSection formData={formData} onChange={onChange} errors={errors} readOnly={readOnly} />
      case 'definition':
        return <ProjectDefinitionSection formData={formData} onChange={onChange} errors={errors} readOnly={readOnly} />
      case 'scope':
        return <ScopeSection formData={formData} onChange={onChange} errors={errors} readOnly={readOnly} />
      case 'tolerances':
        return <TolerancesSection briefId={formData.id} readOnly={readOnly} />
      case 'stakeholders':
        return <StakeholdersSection formData={formData} onChange={onChange} errors={errors} readOnly={readOnly} />
      case 'interfaces':
        return <InterfacesSection formData={formData} onChange={onChange} errors={errors} readOnly={readOnly} />
      case 'business-case':
        return <OutlineBusinessCaseSection formData={formData} onChange={onChange} errors={errors} readOnly={readOnly} />
      case 'products':
        return (
          <div className="space-y-8">
            <ProductDescriptionSection briefId={formData.id} readOnly={readOnly} />
            <ProductQualitySection formData={formData} onChange={onChange} errors={errors} readOnly={readOnly} />
          </div>
        )
      case 'approach':
        return <ProjectApproachSection formData={formData} onChange={onChange} errors={errors} readOnly={readOnly} />
      case 'milestones':
        return (
          <ProjectMilestonesSummary
            projectId={formData.project_id || null}
            loadMilestones={listMilestones}
            manageHref={formData.project_id ? `/platform/milestones?projectId=${formData.project_id}` : null}
          />
        )
      case 'team':
        return <TeamStructureSection formData={formData} onChange={onChange} errors={errors} readOnly={readOnly} />
      case 'roles':
        return <RoleDescriptionsSection briefId={formData.id} readOnly={readOnly} />
      case 'references':
        return <ReferencesSection briefId={formData.id} readOnly={readOnly} />
      case 'custom-fields':
        return (
          <RecordCustomFields
            projectId={formData.project_id}
            entityType="project_brief"
            entityId={formData.id}
            screenCode={documentMode === 'charter' ? 'charter_detail' : 'brief_detail'}
            mode={readOnly ? 'view' : 'edit'}
            alwaysShow
            title="Custom Fields"
          />
        )
      case 'audit':
        return !formData?.id ? (
          <p className="text-sm text-gray-500 dark:text-gray-400">Audit details appear after this brief is saved.</p>
        ) : (
          <AuditDetailsPanel description="Who created or changed this project brief, and how it is classified.">
            <AuditCard title="Identity" description="How this brief is labelled and tracked.">
              <AuditField label="Title" value={formData.brief_title || formData.project_title} />
              <AuditField label="Status" value={humanizeAuditToken(formData.status)} />
            </AuditCard>
            <AuditCard title="Classification" description="Where this brief sits.">
              <AuditField label="Project definition" value={formData.project_definition} />
            </AuditCard>
            <AuditCard title="Record history" description="When this brief was created and last changed.">
              <AuditField label="Created by" value={formData.created_by ? auditUserLabels[formData.created_by] || null : null} />
              <AuditTimestampPair dateLabel="Created at" value={formData.created_at} />
              <AuditField label="Updated by" value={formData.updated_by ? auditUserLabels[formData.updated_by] || null : null} />
              <AuditTimestampPair dateLabel="Last updated" value={formData.updated_at} />
            </AuditCard>
          </AuditDetailsPanel>
        )
      default:
        return null
    }
  }

  const onFillFromFile = ({ fields }) => {
    if (!onChange || !fields) return
    Object.entries(fields).forEach(([key, value]) => {
      if (value == null || String(value).trim() === '') return
      onChange({ target: { name: key, value } })
    })
  }

  return (
    <div className="space-y-6">
      {!readOnly && (
        <FillFromFilePanel
          documentFields={ENTITY_CATALOG.charter_brief.documentFields}
          db={platformDb}
          onApply={onFillFromFile}
        />
      )}
      {!readOnly && formData.id && (
        <BriefCompletionProgress briefId={formData.id} />
      )}

      <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700">
        <div className="border-b border-gray-200 dark:border-gray-700 px-2">
          <DetailAuditTabList
            activeTab={activeTab}
            onChange={setActiveTab}
            ariaLabel="Project brief sections"
            tabs={[
              ...BRIEF_CONTENT_TABS.map((tab) => ({ value: tab.id, label: tab.label })),
              { value: 'custom-fields', label: 'Custom Fields' },
              { value: 'audit', label: 'Audit details' },
            ]}
          />
        </div>

        <div className="p-6">
          <FieldHelpScope helpKeys={BRIEF_HELP_KEYS}>{renderTabContent()}</FieldHelpScope>
        </div>
      </div>

      {!readOnly && (
        <div className="flex flex-wrap justify-end items-center gap-3 bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-4">
          {showHoldButton && (
            <HoldButton
              entityType="project_brief"
              entityId={formData.id}
              formData={formData}
              onHoldComplete={onHoldComplete}
            />
          )}
          {onSaveDraft && (
            <button
              type="button"
              onClick={onSaveDraft}
              disabled={saving}
              className="px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save Draft'}
            </button>
          )}
          {onSave && (
            <button
              type="button"
              onClick={onSave}
              disabled={saving}
              className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save'}
            </button>
          )}
          {onSubmit && (
            <button
              type="button"
              onClick={onSubmit}
              disabled={saving}
              className="px-4 py-2 bg-green-700 text-white rounded-lg hover:bg-green-800 disabled:opacity-50"
            >
              {saving ? 'Submitting...' : 'Submit for Approval'}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
