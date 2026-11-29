/**
 * Practice Exception Report Create Page
 */

import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { createPracticeExceptionReport } from '../../services/sim/practiceExceptionReportService'
import DetailAuditTabList from '@nidus/ui/DetailAuditTabList'
import FieldLabelWithHelp from '@nidus/ui/FieldLabelWithHelp'

export default function PracticeExceptionReportCreate() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const projectId = searchParams.get('projectId')
  const [loading, setLoading] = useState(false)
  const [formData, setFormData] = useState({
    report_title: '',
    report_date: new Date().toISOString().split('T')[0],
    exception_description: '',
    tolerance_exceeded: 'time'
  })
  const [formTab, setFormTab] = useState('details')

  const handleSubmit = async (e) => {
    e.preventDefault()
    try {
      setLoading(true)
      const result = await createPracticeExceptionReport(projectId, { ...formData, report_reference: `ER-${Date.now()}` })
      if (result.success) {
        navigate(`/simulator/practice-exception-reports/${result.data.id}?projectId=${projectId}`)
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
      <h1 className="text-3xl font-bold text-gray-900 dark:text-white mb-6">Create Practice Exception Report</h1>
      <DetailAuditTabList activeTab={formTab} onChange={setFormTab} />
      {formTab === 'audit' ? (
        <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-6">
          <p className="text-sm text-gray-500 dark:text-gray-400">Audit details appear after this report is saved.</p>
        </div>
      ) : (
      <form onSubmit={handleSubmit} className="bg-white dark:bg-gray-800 rounded-lg shadow p-6 space-y-6">
        <div>
          <FieldLabelWithHelp helpKey="sim.practice_exception_reports.report_title" htmlFor="fh-practice-exception-reports-report-title" className="block text-sm font-medium mb-2">Report Title *</FieldLabelWithHelp>
          <input id="fh-practice-exception-reports-report-title" type="text" required value={formData.report_title} onChange={(e) => setFormData({ ...formData, report_title: e.target.value })} className="w-full px-3 py-2 border rounded-lg bg-white dark:bg-gray-700" />
        </div>
        <div>
          <FieldLabelWithHelp helpKey="sim.practice_exception_reports.exception_description" htmlFor="fh-practice-exception-reports-exception-description" className="block text-sm font-medium mb-2">Exception Description *</FieldLabelWithHelp>
          <textarea id="fh-practice-exception-reports-exception-description" required value={formData.exception_description} onChange={(e) => setFormData({ ...formData, exception_description: e.target.value })} rows={6} className="w-full px-3 py-2 border rounded-lg bg-white dark:bg-gray-700" />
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
