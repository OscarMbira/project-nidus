import { useState, useEffect } from 'react'
import FieldLabelWithHelp from '@nidus/ui/FieldLabelWithHelp'
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import { X, Save, ClipboardList } from 'lucide-react'
import TestCaseStepEditor from './TestCaseStepEditor'
import { platformDb } from '@nidus/supabase'
import MultiLineListInput, { parseMultiLineValue } from '@nidus/ui/MultiLineListInput'
import AuditDetailsPanel from '@nidus/ui/AuditDetailsPanel'
import AuditCard from '@nidus/ui/AuditCard'
import AuditField from '@nidus/ui/AuditField'
import AuditTimestampPair from '@nidus/ui/AuditTimestampPair'
import { humanizeAuditToken, resolveAuditUserLabels } from '@nidus/shared/utils/auditDisplayUtils'

const PRIORITIES = ['critical','high','medium','low']
const TEST_TYPES = [
  { value: 'manual', label: 'Manual' },
  { value: 'automated', label: 'Automated' },
  { value: 'semi-automated', label: 'Semi-Automated' },
  { value: 'exploratory', label: 'Exploratory' },
]
const STATUSES    = ['draft','active','deprecated','archived']

function tagsToListValue(tags) {
  if (Array.isArray(tags)) return tags.map((tag) => String(tag).trim()).filter(Boolean).join('\n')
  if (typeof tags === 'string') return tags
  return ''
}

function TestCaseFormBody({
  testCase,
  projectId,
  suites = [],
  initialSuiteId = '',
  onSave,
  onClose,
  projectIdKey = 'project_id',
  /** `modal` = overlay (edit from detail). `inline` = full page / embedded card (create flow). */
  layout = 'modal',
}) {
  const [form, setForm] = useState({
    title: '',
    description: '',
    preconditions: '',
    expected_result: '',
    test_data: '',
    test_type: 'manual',
    priority: 'medium',
    status: 'active',
    suite_id: '',
    module_area: '',
    requirement_ref: '',
    estimated_duration_minutes: 5,
    tags: '',
    steps: [],
  })
  const [saving, setSaving] = useState(false)
  const [errors, setErrors] = useState({})
  /** `general` = metadata & narrative fields; `steps` = step-by-step editor only */
  const [activeTab, setActiveTab] = useState('general')
  const [auditUserLabels, setAuditUserLabels] = useState({})

  useEffect(() => {
    setActiveTab('general')
  }, [testCase?.id])

  useEffect(() => {
    if (activeTab !== 'audit' || !testCase) return
    ;(async () => {
      const labels = await resolveAuditUserLabels(platformDb, [testCase.created_by, testCase.updated_by])
      setAuditUserLabels(labels)
    })()
  }, [activeTab, testCase])

  useEffect(() => {
    if (testCase) {
      setForm({
        title: testCase.title || '',
        description: testCase.description || '',
        preconditions: testCase.preconditions || '',
        expected_result: testCase.expected_result || '',
        test_data: testCase.test_data || '',
        test_type: testCase.test_type || 'manual',
        priority: testCase.priority || 'medium',
        status: testCase.status || 'active',
        suite_id: testCase.suite_id || '',
        module_area: testCase.module_area || '',
        requirement_ref: testCase.requirement_ref || '',
        estimated_duration_minutes: testCase.estimated_duration_minutes || 5,
        tags: tagsToListValue(testCase.tags),
        steps: testCase.steps || [],
      })
    }
  }, [testCase])

  useEffect(() => {
    if (!testCase && initialSuiteId) {
      setForm((f) => ({ ...f, suite_id: initialSuiteId }))
    }
  }, [initialSuiteId, testCase])

  const validate = () => {
    const errs = {}
    if (!form.title.trim()) errs.title = 'Title is required'
    setErrors(errs)
    return Object.keys(errs).length === 0
  }

  const handleSubmit = async e => {
    e.preventDefault()
    if (!validate()) return
    setSaving(true)
    try {
      const payload = {
        ...form,
        [projectIdKey]: projectId,
        suite_id: form.suite_id || null,
        tags: parseMultiLineValue(form.tags),
        estimated_duration_minutes: parseInt(form.estimated_duration_minutes) || 5,
      }
      await onSave(payload)
    } finally {
      setSaving(false)
    }
  }

  const inputCls = hasErr => `w-full bg-white dark:bg-gray-900 border ${hasErr ? 'border-red-500' : 'border-gray-300 dark:border-gray-600'}
    rounded-lg px-3 py-2 text-gray-900 dark:text-gray-100 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500`

  const inner = (
    <div
      className={
        layout === 'modal'
          ? 'bg-white dark:bg-gray-800 rounded-xl shadow-2xl w-full max-w-2xl border border-gray-200 dark:border-gray-700 my-4'
          : 'bg-white dark:bg-gray-800 rounded-xl shadow-lg w-full sm:w-[75%] max-w-full min-w-0 border border-gray-200 dark:border-gray-700 mx-auto'
      }
    >
        {/* Sticky header only in modal scroll; inline + TestingPageShell both used sticky top-0 and overlapped */}
        <div
          className={`flex items-center justify-between p-5 border-b border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 rounded-t-xl ${
            layout === 'modal' ? 'sticky top-0 z-10' : ''
          }`}
        >
          <div className="flex items-center gap-2">
            <ClipboardList className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">
              {testCase ? 'Edit Test Case' : 'New Test Case'}
            </h2>
            {testCase?.test_case_ref && (
              <span className="text-xs bg-gray-100 text-gray-800 dark:bg-gray-700 dark:text-gray-100 px-2 py-0.5 rounded">
                {testCase.test_case_ref}
              </span>
            )}
          </div>
          <button type="button" onClick={onClose} className="text-gray-600 hover:text-gray-900 dark:text-gray-300 dark:hover:text-white" aria-label="Close">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col">
          <div className="border-b border-gray-200 dark:border-gray-700 px-5 shrink-0">
            <nav className="flex gap-1" role="tablist" aria-label="Test case sections">
              <button
                type="button"
                role="tab"
                id="test-case-tab-general"
                aria-selected={activeTab === 'general'}
                aria-controls="test-case-panel-general"
                onClick={() => setActiveTab('general')}
                className={`px-4 py-3 text-sm font-medium border-b-2 -mb-px transition-colors ${
                  activeTab === 'general'
                    ? 'border-blue-600 text-blue-700 dark:border-blue-400 dark:text-blue-300'
                    : 'border-transparent text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-200'
                }`}
              >
                General
              </button>
              <button
                type="button"
                role="tab"
                id="test-case-tab-steps"
                aria-selected={activeTab === 'steps'}
                aria-controls="test-case-panel-steps"
                onClick={() => setActiveTab('steps')}
                className={`inline-flex items-center gap-2 px-4 py-3 text-sm font-medium border-b-2 -mb-px transition-colors ${
                  activeTab === 'steps'
                    ? 'border-blue-600 text-blue-700 dark:border-blue-400 dark:text-blue-300'
                    : 'border-transparent text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-200'
                }`}
              >
                Test steps
                {form.steps.length > 0 && (
                  <span className="text-xs bg-gray-100 text-gray-800 dark:bg-gray-700 dark:text-gray-100 px-2 py-0.5 rounded-full tabular-nums">
                    {form.steps.length}
                  </span>
                )}
              </button>
              <button
                type="button"
                role="tab"
                id="test-case-tab-audit"
                aria-selected={activeTab === 'audit'}
                aria-controls="test-case-panel-audit"
                onClick={() => setActiveTab('audit')}
                className={`px-4 py-3 text-sm font-medium border-b-2 -mb-px transition-colors ${
                  activeTab === 'audit'
                    ? 'border-blue-600 text-blue-700 dark:border-blue-400 dark:text-blue-300'
                    : 'border-transparent text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-200'
                }`}
              >
                Audit details
              </button>
            </nav>
          </div>

          <div className="p-5 space-y-4 flex-1 min-h-0">
            <div
              id="test-case-panel-general"
              role="tabpanel"
              aria-labelledby="test-case-tab-general"
              hidden={activeTab !== 'general'}
              className={activeTab !== 'general' ? 'hidden' : 'space-y-4'}
            >
              {/* Title */}
              <div>
                <FieldLabelWithHelp helpKey="sim.test_cases.title" className="block text-sm font-medium text-gray-700 dark:text-gray-200 mb-1" required>
                  Title <span className="text-red-700 dark:text-red-400">*</span>
                </FieldLabelWithHelp>
                <input
                  value={form.title}
                  onChange={e => setForm(f => ({ ...f, title: e.target.value }))}
                  className={inputCls(errors.title)}
                  placeholder="e.g. User can log in with valid credentials"
                />
                {errors.title && <p className="text-red-700 dark:text-red-400 text-xs mt-1">{errors.title}</p>}
              </div>

              {/* Suite + Type */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <FieldLabelWithHelp helpKey="sim.test_cases.suite_id" className="block text-sm font-medium text-gray-700 dark:text-gray-200 mb-1">Test Suite</FieldLabelWithHelp>
                  <select
                    value={form.suite_id}
                    onChange={e => setForm(f => ({ ...f, suite_id: e.target.value }))}
                    className={inputCls(false)}
                  >
                    <option value="">— No Suite —</option>
                    {suites.map(s => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <FieldLabelWithHelp helpKey="sim.test_cases.test_type" className="block text-sm font-medium text-gray-700 dark:text-gray-200 mb-1">Test Type</FieldLabelWithHelp>
                  <select
                    value={form.test_type}
                    onChange={e => setForm(f => ({ ...f, test_type: e.target.value }))}
                    className={inputCls(false)}
                  >
                    {TEST_TYPES.map((t) => (
                      <option key={t.value} value={t.value}>{t.label}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Priority + Status */}
              <div className="grid grid-cols-3 gap-4">
                <div>
                  <FieldLabelWithHelp helpKey="sim.test_cases.priority" className="block text-sm font-medium text-gray-700 dark:text-gray-200 mb-1">Priority</FieldLabelWithHelp>
                  <select
                    value={form.priority}
                    onChange={e => setForm(f => ({ ...f, priority: e.target.value }))}
                    className={inputCls(false)}
                  >
                    {PRIORITIES.map(p => (
                      <option key={p} value={p}>{p.charAt(0).toUpperCase() + p.slice(1)}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <FieldLabelWithHelp helpKey="sim.test_cases.status" className="block text-sm font-medium text-gray-700 dark:text-gray-200 mb-1">Status</FieldLabelWithHelp>
                  <select
                    value={form.status}
                    onChange={e => setForm(f => ({ ...f, status: e.target.value }))}
                    className={inputCls(false)}
                  >
                    {STATUSES.map(s => (
                      <option key={s} value={s}>{s.charAt(0).toUpperCase() + s.slice(1)}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <FieldLabelWithHelp helpKey="sim.test_cases.estimated_duration_minutes" className="block text-sm font-medium text-gray-700 dark:text-gray-200 mb-1">Est. Duration (min)</FieldLabelWithHelp>
                  <input
                    type="number" min="1"
                    value={form.estimated_duration_minutes}
                    onChange={e => setForm(f => ({ ...f, estimated_duration_minutes: e.target.value }))}
                    className={inputCls(false)}
                  />
                </div>
              </div>

              {/* Description + Preconditions (one row, two columns) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="min-w-0">
                  <FieldLabelWithHelp helpKey="sim.test_cases.description" className="block text-sm font-medium text-gray-700 dark:text-gray-200 mb-1">Description</FieldLabelWithHelp>
                  <textarea
                    value={form.description}
                    onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
                    rows={4}
                    className="w-full bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-600 rounded-lg px-3 py-2 text-gray-900 dark:text-gray-100 text-sm
                      focus:outline-none focus:ring-2 focus:ring-blue-500 resize-y min-h-[6rem]"
                  />
                </div>
                <div className="min-w-0">
                  <FieldLabelWithHelp helpKey="sim.test_cases.preconditions" className="block text-sm font-medium text-gray-700 dark:text-gray-200 mb-1">Preconditions</FieldLabelWithHelp>
                  <textarea
                    value={form.preconditions}
                    onChange={e => setForm(f => ({ ...f, preconditions: e.target.value }))}
                    rows={4}
                    placeholder="What must be true before this test can run…"
                    className="w-full bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-600 rounded-lg px-3 py-2 text-gray-900 dark:text-gray-100 text-sm
                      focus:outline-none focus:ring-2 focus:ring-blue-500 resize-y min-h-[6rem]"
                  />
                </div>
              </div>

              {/* Expected Result */}
              <div>
                <FieldLabelWithHelp helpKey="sim.test_cases.expected_result" className="block text-sm font-medium text-gray-700 dark:text-gray-200 mb-1">Overall Expected Result</FieldLabelWithHelp>
                <textarea
                  value={form.expected_result}
                  onChange={e => setForm(f => ({ ...f, expected_result: e.target.value }))}
                  rows={2}
                  className="w-full bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-600 rounded-lg px-3 py-2 text-gray-900 dark:text-gray-100 text-sm
                    focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
                />
              </div>

              {/* Module + Requirement */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <FieldLabelWithHelp helpKey="sim.test_cases.module_area" className="block text-sm font-medium text-gray-700 dark:text-gray-200 mb-1">Module / Area</FieldLabelWithHelp>
                  <input
                    value={form.module_area}
                    onChange={e => setForm(f => ({ ...f, module_area: e.target.value }))}
                    className={inputCls(false)}
                    placeholder="e.g. Authentication"
                  />
                </div>
                <div>
                  <FieldLabelWithHelp helpKey="sim.test_cases.requirement_ref" className="block text-sm font-medium text-gray-700 dark:text-gray-200 mb-1">Requirement Ref</FieldLabelWithHelp>
                  <input
                    value={form.requirement_ref}
                    onChange={e => setForm(f => ({ ...f, requirement_ref: e.target.value }))}
                    className={inputCls(false)}
                    placeholder="e.g. REQ-001"
                  />
                </div>
              </div>

              {/* Tags */}
              <div>
                <FieldLabelWithHelp helpKey="sim.test_cases.tags" className="block text-sm font-medium text-gray-700 dark:text-gray-200 mb-1">Tags</FieldLabelWithHelp>
                <MultiLineListInput
                  viewModeId="testing-test-case-tags"
                  value={form.tags}
                  onChange={(value) => setForm((f) => ({ ...f, tags: value }))}
                  itemColumnLabel="Tag"
                  placeholder="Add a tag"
                  ariaLabelPrefix="tag"
                />
              </div>
            </div>

            <div
              id="test-case-panel-steps"
              role="tabpanel"
              aria-labelledby="test-case-tab-steps"
              hidden={activeTab !== 'steps'}
              className={activeTab !== 'steps' ? 'hidden' : 'space-y-3 min-h-[12rem]'}
            >
              <TestCaseStepEditor
                steps={form.steps}
                projectId={projectId}
                onChange={steps => setForm(f => ({ ...f, steps }))}
              />
            </div>

            <div
              id="test-case-panel-audit"
              role="tabpanel"
              aria-labelledby="test-case-tab-audit"
              hidden={activeTab !== 'audit'}
              className={activeTab !== 'audit' ? 'hidden' : ''}
            >
              {!testCase ? (
                <p className="text-sm text-gray-700 dark:text-gray-200">Audit details appear after this test case is saved.</p>
              ) : (
                <AuditDetailsPanel description="Who created or changed this test case, and how it is classified.">
                  <AuditCard title="Identity" description="How this test case is labelled and tracked.">
                    <AuditField label="Reference" value={testCase.test_case_ref} />
                    <AuditField label="Title" value={testCase.title} />
                    <AuditField label="Status" value={humanizeAuditToken(testCase.status)} />
                  </AuditCard>
                  <AuditCard title="Classification" description="How this test case is categorised.">
                    <AuditField label="Test type" value={humanizeAuditToken(testCase.test_type)} />
                    <AuditField label="Priority" value={humanizeAuditToken(testCase.priority)} />
                  </AuditCard>
                  <AuditCard title="Record history" description="When this test case was created and last changed.">
                    <AuditField label="Created by" value={testCase.created_by ? auditUserLabels[testCase.created_by] || null : null} />
                    <AuditTimestampPair dateLabel="Created at" value={testCase.created_at} />
                    <AuditField label="Updated by" value={testCase.updated_by ? auditUserLabels[testCase.updated_by] || null : null} />
                    <AuditTimestampPair dateLabel="Last updated" value={testCase.updated_at} />
                  </AuditCard>
                </AuditDetailsPanel>
              )}
            </div>
          </div>

          {/* Footer */}
          <div className="flex justify-end gap-3 px-5 pb-5 pt-2 border-t border-gray-200 dark:border-gray-700">
            <button type="button" onClick={onClose}
              className="px-4 py-2 text-sm text-gray-700 hover:text-gray-900 dark:text-gray-200 dark:hover:text-white border border-gray-300 dark:border-gray-600 rounded-lg">
              Cancel
            </button>
            <button type="submit" disabled={saving}
              className="flex items-center gap-2 px-4 py-2 text-sm bg-blue-600 hover:bg-blue-700
                text-white rounded-lg disabled:opacity-60">
              <Save className="w-4 h-4" />
              {saving ? 'Saving…' : testCase ? 'Update Test Case' : 'Create Test Case'}
            </button>
          </div>
        </form>
    </div>
  )

  if (layout === 'modal') {
    return (
      <div className="fixed inset-0 bg-black/60 flex items-start justify-center z-50 p-4 overflow-y-auto">
        {inner}
      </div>
    )
  }

  return <div className="w-full">{inner}</div>
}

// v1345 slice 4 Simulator parity: field help (sim.* keys aliased to the Platform help).
const HELP_KEYS = [
  'sim.test_cases.title',
  'sim.test_cases.suite_id',
  'sim.test_cases.test_type',
  'sim.test_cases.priority',
  'sim.test_cases.status',
  'sim.test_cases.estimated_duration_minutes',
  'sim.test_cases.description',
  'sim.test_cases.preconditions',
  'sim.test_cases.expected_result',
  'sim.test_cases.module_area',
  'sim.test_cases.requirement_ref',
  'sim.test_cases.tags',
]

export default function TestCaseForm(props) {
  return (
    <FieldHelpScope helpKeys={HELP_KEYS}>
      <TestCaseFormBody {...props} />
    </FieldHelpScope>
  )
}
