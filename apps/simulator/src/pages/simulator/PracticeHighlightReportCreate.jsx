/**
 * Practice Highlight Report Create Page
 */

import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { createPracticeHighlightReport } from '../../services/sim/practiceHighlightReportService'
import DetailAuditTabList from '@nidus/ui/DetailAuditTabList'
import DraftWithAiButton from '@nidus/ui/ai/DraftWithAiButton.jsx'
import RegionalDateInput from '@nidus/ui/RegionalDateInput'
import FieldLabelWithHelp from '@nidus/ui/FieldLabelWithHelp'
import { simDb } from '@nidus/supabase'
import { getLatestStatusUpdate } from '@nidus/shared/mobileApprovals/mobileApprovalsService.js'
import { highlightPrefill } from '@nidus/shared/mobileApprovals/approvalLinks.js'

export default function PracticeHighlightReportCreate() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const projectId = searchParams.get('projectId')
  const [loading, setLoading] = useState(false)
  const [formData, setFormData] = useState({
    report_title: '',
    report_date: new Date().toISOString().split('T')[0],
    executive_summary: ''
  })
  const [formTab, setFormTab] = useState('details')
  const [startedFrom, setStartedFrom] = useState('')

  // v1370 M9: start from the practice project's latest quick status update.
  useEffect(() => {
    if (!projectId) return undefined
    let cancelled = false
    getLatestStatusUpdate(simDb, projectId).then((update) => {
      if (cancelled) return
      const opts = { textField: 'executive_summary', statusField: null }
      // The form is still empty when the update arrives, unless the learner has already typed a summary.
      const probe = highlightPrefill(update, {}, opts)
      if (!probe) return
      setFormData((prev) => {
        const prefill = highlightPrefill(update, prev, opts)
        return prefill ? { ...prev, ...prefill.fields } : prev
      })
      setStartedFrom(probe.reference || 'the latest status update')
    })
    return () => { cancelled = true }
  }, [projectId])

  const handleSubmit = async (e) => {
    e.preventDefault()
    try {
      setLoading(true)
      const result = await createPracticeHighlightReport(projectId, { ...formData, report_reference: `HR-${Date.now()}` })
      if (result.success) {
        navigate(`/simulator/practice-highlight-reports/${result.data.id}?projectId=${projectId}`)
      } else {
        alert('Error: ' + result.error)
      }
    } catch (error) {
      console.error('Error creating report:', error)
      alert('Error: ' + error.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <button onClick={() => navigate(-1)} className="mb-4 inline-flex items-center text-sm text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-white">
        <ArrowLeft className="h-4 w-4 mr-2" /> Back
      </button>
      <h1 className="text-3xl font-bold text-gray-900 dark:text-white mb-6">Create Practice Highlight Report</h1>
      {/* v1272 D12: AI drafts the practice report from your practice project data */}
      <DraftWithAiButton projectId={projectId} className="mb-4" />
      <DetailAuditTabList activeTab={formTab} onChange={setFormTab} />
      {startedFrom && (
        <p role="status" className="mb-3 text-xs text-gray-500 dark:text-gray-400">Started from status update {startedFrom}. Change anything you need.</p>
      )}
      {formTab === 'audit' ? (
        <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-6">
          <p className="text-sm text-gray-500 dark:text-gray-400">Audit details appear after this report is saved.</p>
        </div>
      ) : (
      <form onSubmit={handleSubmit} className="bg-white dark:bg-gray-800 rounded-lg shadow p-6 space-y-6">
        <div>
          <FieldLabelWithHelp helpKey="sim.practice_highlight_reports.report_title" htmlFor="fh-practice-highlight-reports-report-title" className="block text-sm font-medium mb-2">Report Title *</FieldLabelWithHelp>
          <input id="fh-practice-highlight-reports-report-title" type="text" required value={formData.report_title} onChange={(e) => setFormData({ ...formData, report_title: e.target.value })} className="w-full px-3 py-2 border rounded-lg bg-white dark:bg-gray-700" />
        </div>
        <div>
          <FieldLabelWithHelp helpKey="sim.practice_highlight_reports.report_date" htmlFor="fh-practice-highlight-reports-report-date" className="block text-sm font-medium mb-2">Report Date *</FieldLabelWithHelp>
          <RegionalDateInput id="fh-practice-highlight-reports-report-date" eventStyle required value={formData.report_date} onChange={(e) => setFormData({ ...formData, report_date: e.target.value })} className="w-full px-3 py-2 border rounded-lg bg-white dark:bg-gray-700" />
        </div>
        <div>
          <FieldLabelWithHelp helpKey="sim.practice_highlight_reports.executive_summary" htmlFor="fh-practice-highlight-reports-executive-summary" className="block text-sm font-medium mb-2">Executive Summary</FieldLabelWithHelp>
          <textarea id="fh-practice-highlight-reports-executive-summary" value={formData.executive_summary} onChange={(e) => setFormData({ ...formData, executive_summary: e.target.value })} rows={6} className="w-full px-3 py-2 border rounded-lg bg-white dark:bg-gray-700" />
        </div>
        <div className="flex justify-end gap-4">
          <button type="button" onClick={() => navigate(-1)} className="px-4 py-2 border rounded-lg">Cancel</button>
          <button type="submit" disabled={loading} className="px-4 py-2 bg-blue-600 text-white rounded-lg disabled:opacity-50">{loading ? 'Creating...' : 'Create Report'}</button>
        </div>
      </form>
      )}
    </div>
  )
}
