/**
 * Practice Checkpoint Report Create Page
 */

import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { createPracticeCheckpointReport } from '../../services/sim/practiceCheckpointReportService'
import DetailAuditTabList from '@nidus/ui/DetailAuditTabList'
import RegionalDateInput from '@nidus/ui/RegionalDateInput'
import FieldLabelWithHelp from '@nidus/ui/FieldLabelWithHelp'

export default function PracticeCheckpointReportCreate() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const projectId = searchParams.get('projectId')
  const [loading, setLoading] = useState(false)
  const [formData, setFormData] = useState({
    report_title: '',
    checkpoint_date: new Date().toISOString().split('T')[0],
    report_summary: '',
    progress_summary: ''
  })
  const [formTab, setFormTab] = useState('details')

  const handleSubmit = async (e) => {
    e.preventDefault()
    try {
      setLoading(true)
      const result = await createPracticeCheckpointReport(projectId, formData)
      if (result.success) {
        navigate(`/simulator/practice-checkpoint-reports/${result.data.id}?projectId=${projectId}`)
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
      <button onClick={() => navigate(-1)} className="mb-4 inline-flex items-center text-sm text-gray-500 dark:text-gray-400 hover:text-gray-700">
        <ArrowLeft className="h-4 w-4 mr-2" /> Back
      </button>
      <h1 className="text-3xl font-bold text-gray-900 dark:text-white mb-6">Create Practice Checkpoint Report</h1>
      <DetailAuditTabList activeTab={formTab} onChange={setFormTab} />
      {formTab === 'audit' ? (
        <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-6">
          <p className="text-sm text-gray-500 dark:text-gray-400">Audit details appear after this report is saved.</p>
        </div>
      ) : (
      <form onSubmit={handleSubmit} className="bg-white dark:bg-gray-800 rounded-lg shadow p-6 space-y-6">
        <div>
          <FieldLabelWithHelp helpKey="sim.practice_checkpoint_reports.report_title" htmlFor="fh-practice-checkpoint-reports-report-title" className="block text-sm font-medium mb-2">Report Title</FieldLabelWithHelp>
          <input id="fh-practice-checkpoint-reports-report-title" type="text" value={formData.report_title} onChange={(e) => setFormData({ ...formData, report_title: e.target.value })} className="w-full px-3 py-2 border rounded-lg bg-white dark:bg-gray-700" />
        </div>
        <div>
          <FieldLabelWithHelp helpKey="sim.practice_checkpoint_reports.checkpoint_date" htmlFor="fh-practice-checkpoint-reports-checkpoint-date" className="block text-sm font-medium mb-2">Checkpoint Date *</FieldLabelWithHelp>
          <RegionalDateInput id="fh-practice-checkpoint-reports-checkpoint-date" eventStyle required value={formData.checkpoint_date} onChange={(e) => setFormData({ ...formData, checkpoint_date: e.target.value })} className="w-full px-3 py-2 border rounded-lg bg-white dark:bg-gray-700" />
        </div>
        <div>
          <FieldLabelWithHelp helpKey="sim.practice_checkpoint_reports.progress_summary" htmlFor="fh-practice-checkpoint-reports-progress-summary" className="block text-sm font-medium mb-2">Progress Summary</FieldLabelWithHelp>
          <textarea id="fh-practice-checkpoint-reports-progress-summary" value={formData.progress_summary} onChange={(e) => setFormData({ ...formData, progress_summary: e.target.value })} rows={4} className="w-full px-3 py-2 border rounded-lg bg-white dark:bg-gray-700" />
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
