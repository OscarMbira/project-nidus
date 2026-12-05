/**
 * BusinessCaseForm
 * Multi-section create/edit form for the Business Case document.
 * Sections are shown as tabs for clarity.
 */

import { useState, useEffect } from 'react'
import FieldLabelWithHelp from '@nidus/ui/FieldLabelWithHelp'
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import BusinessCaseFinancials from './BusinessCaseFinancials'
import { platformDb } from '@nidus/supabase'
import DetailAuditTabList from '@nidus/ui/DetailAuditTabList'
import AuditDetailsPanel from '@nidus/ui/AuditDetailsPanel'
import AuditCard from '@nidus/ui/AuditCard'
import AuditField from '@nidus/ui/AuditField'
import AuditTimestampPair from '@nidus/ui/AuditTimestampPair'
import { humanizeAuditToken, resolveAuditUserLabels } from '@nidus/shared/utils/auditDisplayUtils'
import MultiLineListInput from '@nidus/ui/MultiLineListInput'
import TableListInput from '@nidus/ui/TableListInput'
import RecordCustomFields from '../shared-app/RecordCustomFields'
import RegionalDateInput from '@nidus/ui/RegionalDateInput'
import FillFromFilePanel from '@nidus/ui/migration/FillFromFilePanel.jsx'
import { ENTITY_CATALOG } from '@nidus/shared/bulkImport'

const KEY_MILESTONE_COLUMNS = [
  { key: 'milestone', label: 'Milestone' },
  { key: 'target_date', label: 'Target Date' },
]

const SECTIONS = [
  { id: 'summary', label: 'Executive Summary' },
  { id: 'reasons', label: 'Reasons' },
  { id: 'options', label: 'Business Options' },
  { id: 'timescale', label: 'Timescale' },
  { id: 'costs', label: 'Costs & Investment' },
  { id: 'risks', label: 'Major Risks' },
  { id: 'disbenefits', label: 'Dis-benefits' },
]

const RECOMMENDED_OPTIONS = [
  { value: '', label: '— Select —' },
  { value: 'do_nothing', label: 'Do Nothing' },
  { value: 'do_minimum', label: 'Do Minimum' },
  { value: 'do_something', label: 'Do Something' },
  { value: 'other', label: 'Other' },
]

const RISK_RATINGS = [
  { value: '', label: '— Select —' },
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'critical', label: 'Critical' },
]

function BusinessCaseFormBody({ data, onChange, errors = {}, projectId = null }) {
  const [activeSection, setActiveSection] = useState('summary')
  const [auditUserLabels, setAuditUserLabels] = useState({})

  useEffect(() => {
    if (activeSection !== 'audit' || !data?.id) return
    let cancelled = false
    ;(async () => {
      const labels = await resolveAuditUserLabels(platformDb, [data.updated_by])
      if (!cancelled) setAuditUserLabels(labels || {})
    })()
    return () => { cancelled = true }
  }, [activeSection, data?.id, data?.updated_by])

  const field = (key) => ({
    value: data[key] ?? '',
    onChange: (e) => onChange({ [key]: e.target.value }),
  })

  const setListField = (key, value) => onChange({ [key]: value })

  const labelClass = 'block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1'
  const inputClass = 'w-full px-3 py-2 text-sm rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500'
  const errorClass = 'text-xs text-red-500 mt-1'

  return (
    <div>
      <div className="mb-4">
        <FillFromFilePanel
          documentFields={ENTITY_CATALOG.business_case.documentFields}
          db={platformDb}
          onApply={({ fields }) => {
            const mapped = {}
            if (fields.title) mapped.case_title = fields.title
            if (fields.executive_summary) mapped.executive_summary = fields.executive_summary
            if (fields.reasons) mapped.reasons_for_project = fields.reasons
            if (fields.options) mapped.option_justification = fields.options
            if (fields.expected_benefits) mapped.strategic_alignment = fields.expected_benefits
            if (fields.risks) mapped.major_risks = fields.risks
            if (fields.timescales) mapped.timescale_description = fields.timescales
            if (fields.costs) mapped.option_justification = [mapped.option_justification, fields.costs].filter(Boolean).join('\n\n')
            Object.entries(fields).forEach(([k, v]) => {
              if (v != null && String(v).trim() && data[k] !== undefined) mapped[k] = v
            })
            if (Object.keys(mapped).length) onChange(mapped)
          }}
        />
      </div>
      {/* Section tabs */}
      <div className="mb-6">
        <DetailAuditTabList
          activeTab={activeSection}
          onChange={setActiveSection}
          ariaLabel="Business case sections"
          tabs={[
            ...SECTIONS.map((s) => ({ value: s.id, label: s.label })),
            { value: 'custom-fields', label: 'Custom Fields' },
            { value: 'audit', label: 'Audit details' },
          ]}
        />
      </div>

      {activeSection === 'custom-fields' && (
        <RecordCustomFields
          projectId={projectId || data?.project_id}
          entityType="business_case"
          entityId={data?.id}
          screenCode="business_case_detail"
          mode="edit"
          alwaysShow
          title="Custom Fields"
        />
      )}

      {activeSection === 'audit' && (
        !data?.id ? (
          <p className="text-sm text-gray-500 dark:text-gray-400">Audit details appear after this business case is saved.</p>
        ) : (
          <AuditDetailsPanel description="Who created or changed this business case, and how it is classified.">
            <AuditCard title="Identity" description="How this business case is labelled and tracked.">
              <AuditField label="Reference" value={data.case_reference} />
              <AuditField label="Title" value={data.case_title} />
              <AuditField label="Status" value={humanizeAuditToken(data.document_status)} />
            </AuditCard>
            <AuditCard title="Classification" description="Where this business case sits.">
              <AuditField label="Overall risk rating" value={humanizeAuditToken(data.overall_risk_rating)} />
              <AuditField label="Recommended option" value={humanizeAuditToken(data.recommended_option)} />
            </AuditCard>
            <AuditCard title="Record history" description="When this business case was created and last changed.">
              <AuditField label="Created by" value={data.creator ? [data.creator.first_name, data.creator.last_name].filter(Boolean).join(' ') || data.creator.email : null} />
              <AuditTimestampPair dateLabel="Created at" value={data.created_at} />
              <AuditField label="Updated by" value={data.updated_by ? auditUserLabels[data.updated_by] || null : null} />
              <AuditTimestampPair dateLabel="Last updated" value={data.updated_at} />
            </AuditCard>
          </AuditDetailsPanel>
        )
      )}

      {/* Section: Executive Summary */}
      {activeSection === 'summary' && (
        <div className="space-y-4">
          <div>
            <FieldLabelWithHelp helpKey="public.business_cases.case_title" className={labelClass} required>Business Case Title *</FieldLabelWithHelp>
            <input type="text" {...field('case_title')} placeholder="A clear, concise title for this business case"
              className={`${inputClass} ${errors.case_title ? 'border-red-500' : ''}`} />
            {errors.case_title && <p className={errorClass}>{errors.case_title}</p>}
          </div>
          <div>
            <FieldLabelWithHelp helpKey="public.business_cases.executive_summary" className={labelClass}>Executive Summary</FieldLabelWithHelp>
            <textarea rows={4} {...field('executive_summary')}
              placeholder="A brief overview of the business case — what the project is, why it is needed, and the recommended course of action."
              className={inputClass} />
          </div>
          <div>
            <FieldLabelWithHelp helpKey="public.business_cases.strategic_alignment" className={labelClass}>Strategic Alignment</FieldLabelWithHelp>
            <textarea rows={3} {...field('strategic_alignment')}
              placeholder="How does this project align with organisational strategy, goals, or corporate objectives?"
              className={inputClass} />
          </div>
        </div>
      )}

      {/* Section: Reasons */}
      {activeSection === 'reasons' && (
        <div className="space-y-6">
          <div>
            <FieldLabelWithHelp helpKey="public.business_cases.reasons_for_project" className={labelClass}>Reasons for the Project</FieldLabelWithHelp>
            <MultiLineListInput
              viewModeId="bc-reasons-for-project"
              id="bc_reasons_for_project"
              value={data.reasons_for_project || ''}
              onChange={(next) => setListField('reasons_for_project', next)}
              placeholder="Add a reason…"
              ariaLabelPrefix="reason"
              itemColumnLabel="Reason"
            />
          </div>
          <div>
            <FieldLabelWithHelp helpKey="public.business_cases.problem_statement" className={labelClass}>Problem Statement</FieldLabelWithHelp>
            <MultiLineListInput
              viewModeId="bc-problem-statement"
              id="bc_problem_statement"
              value={data.problem_statement || ''}
              onChange={(next) => setListField('problem_statement', next)}
              placeholder="Add a problem or opportunity point…"
              ariaLabelPrefix="problem point"
              itemColumnLabel="Problem point"
            />
          </div>
        </div>
      )}

      {/* Section: Business Options */}
      {activeSection === 'options' && (
        <div className="space-y-4">
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Summarise the recommended option here. Use the <strong>Options</strong> tab on the view page to add detailed option comparisons.
          </p>
          <div>
            <FieldLabelWithHelp helpKey="public.business_cases.recommended_option" className={labelClass}>Recommended Option</FieldLabelWithHelp>
            <select {...field('recommended_option')} className={inputClass}>
              {RECOMMENDED_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </div>
          <div>
            <FieldLabelWithHelp helpKey="public.business_cases.option_justification" className={labelClass}>Option Justification</FieldLabelWithHelp>
            <MultiLineListInput
              viewModeId="bc-option-justification"
              id="bc_option_justification"
              value={data.option_justification || ''}
              onChange={(next) => setListField('option_justification', next)}
              placeholder="Add a justification point…"
              ariaLabelPrefix="justification"
              itemColumnLabel="Justification"
            />
          </div>
        </div>
      )}

      {/* Section: Timescale */}
      {activeSection === 'timescale' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <FieldLabelWithHelp helpKey="public.business_cases.start_date" className={labelClass}>Planned Start Date</FieldLabelWithHelp>
              <RegionalDateInput eventStyle {...field('start_date')} className={inputClass} />
            </div>
            <div>
              <FieldLabelWithHelp helpKey="public.business_cases.end_date" className={labelClass}>Planned End Date</FieldLabelWithHelp>
              <RegionalDateInput eventStyle {...field('end_date')} className={inputClass} />
            </div>
          </div>
          <div>
            <FieldLabelWithHelp helpKey="public.business_cases.timescale_description" className={labelClass}>Timescale Description</FieldLabelWithHelp>
            <textarea rows={3} {...field('timescale_description')}
              placeholder="Describe the overall timescale and any critical timing constraints."
              className={inputClass} />
          </div>
          <div>
            <FieldLabelWithHelp helpKey="public.business_cases.key_milestones" className={labelClass}>Key Milestones</FieldLabelWithHelp>
            <TableListInput
              viewModeId="bc-key-milestones"
              columns={KEY_MILESTONE_COLUMNS}
              value={data.key_milestones || ''}
              onChange={(next) => setListField('key_milestones', next)}
              ariaLabelPrefix="milestone"
            />
          </div>
        </div>
      )}

      {/* Section: Costs & Investment */}
      {activeSection === 'costs' && (
        <BusinessCaseFinancials
          data={data}
          readOnly={false}
          onChange={(updates) => onChange(updates)}
        />
      )}

      {/* Section: Major Risks */}
      {activeSection === 'risks' && (
        <div className="space-y-4">
          <div>
            <FieldLabelWithHelp helpKey="public.business_cases.major_risks" className={labelClass}>Major Risks Summary</FieldLabelWithHelp>
            <MultiLineListInput
              viewModeId="bc-major-risks"
              id="bc_major_risks"
              value={data.major_risks || ''}
              onChange={(next) => setListField('major_risks', next)}
              placeholder="Add a risk (description, likelihood, impact)…"
              ariaLabelPrefix="risk"
              itemColumnLabel="Risk"
            />
          </div>
          <div>
            <FieldLabelWithHelp helpKey="public.business_cases.overall_risk_rating" className={labelClass}>Overall Risk Rating</FieldLabelWithHelp>
            <select {...field('overall_risk_rating')} className={inputClass}>
              {RISK_RATINGS.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
            </select>
          </div>
        </div>
      )}

      {/* Section: Dis-benefits (optional — organisation may opt out) */}
      {activeSection === 'disbenefits' && (
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            <input
              id="bc_dis_benefits_included"
              type="checkbox"
              checked={data.dis_benefits_included !== false}
              onChange={(e) => onChange({ dis_benefits_included: e.target.checked })}
              className="w-5 h-5 text-blue-600 rounded border-gray-300 dark:border-gray-600"
            />
            <FieldLabelWithHelp helpKey="public.business_cases.dis_benefits_included" htmlFor="bc_dis_benefits_included" className="text-sm font-medium text-gray-700 dark:text-gray-300">
              Capture dis-benefits for this business case
            </FieldLabelWithHelp>
          </div>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            Uncheck if your organisation does not track negative consequences for this case.
          </p>
          {data.dis_benefits_included !== false && (
            <div>
              <FieldLabelWithHelp helpKey="public.business_cases.dis_benefits_description" className={labelClass}>Dis-benefits / Negative Consequences</FieldLabelWithHelp>
              <p className="mb-2 text-xs text-gray-500 dark:text-gray-400">
                Add one dis-benefit per line.
              </p>
              <MultiLineListInput
                viewModeId="bc-dis-benefits-description"
                id="bc_dis_benefits_description"
                value={data.dis_benefits_description || ''}
                onChange={(next) => setListField('dis_benefits_description', next)}
                placeholder="e.g. Temporary productivity dip during cutover"
                ariaLabelPrefix="dis-benefit"
                itemColumnLabel="Dis-benefit"
              />
            </div>
          )}
        </div>
      )}

      {/* Section navigation hint */}
      <div className="mt-6 flex justify-between items-center text-xs text-gray-500 dark:text-gray-400">
        {SECTIONS.findIndex(s => s.id === activeSection) > 0 && (
          <button
            type="button"
            onClick={() => {
              const idx = SECTIONS.findIndex(s => s.id === activeSection)
              setActiveSection(SECTIONS[idx - 1].id)
            }}
            className="px-3 py-1.5 rounded border border-gray-300 dark:border-gray-600 text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700"
          >
            ← Previous
          </button>
        )}
        <span className="mx-auto">
          Section {SECTIONS.findIndex(s => s.id === activeSection) + 1} of {SECTIONS.length}
        </span>
        {SECTIONS.findIndex(s => s.id === activeSection) < SECTIONS.length - 1 && (
          <button
            type="button"
            onClick={() => {
              const idx = SECTIONS.findIndex(s => s.id === activeSection)
              setActiveSection(SECTIONS[idx + 1].id)
            }}
            className="px-3 py-1.5 rounded border border-gray-300 dark:border-gray-600 text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700"
          >
            Next →
          </button>
        )}
      </div>
    </div>
  )
}

// v1345 slice 3: field help for this component (public.business_cases.<column>). The component carries its
// own scope so every page that renders it shows the help.
const HELP_KEYS = [
  'case_title', 'executive_summary', 'strategic_alignment', 'reasons_for_project', 'problem_statement', 'recommended_option', 'option_justification', 'start_date', 'end_date', 'timescale_description', 'key_milestones', 'major_risks', 'overall_risk_rating', 'dis_benefits_included', 'dis_benefits_description',
].map((name) => `public.business_cases.${name}`)

export default function BusinessCaseForm(props) {
  return (
    <FieldHelpScope helpKeys={HELP_KEYS}>
      <BusinessCaseFormBody {...props} />
    </FieldHelpScope>
  )
}
