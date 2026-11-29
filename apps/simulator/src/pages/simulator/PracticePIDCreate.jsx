/**
 * Practice PID Create Page
 */

import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { createPracticePID } from '../../services/sim/practicePIDService'
import DetailAuditTabList from '@nidus/ui/DetailAuditTabList'
import FieldLabelWithHelp from '@nidus/ui/FieldLabelWithHelp'
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'

export default function PracticePIDCreate() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const projectId = searchParams.get('projectId')
  const [loading, setLoading] = useState(false)
  const [formData, setFormData] = useState({
    pid_title: '',
    pid_description: '',
    project_definition: '',
    project_scope: ''
  })
  const [formTab, setFormTab] = useState('details')

  const handleSubmit = async (e) => {
    e.preventDefault()
    try {
      setLoading(true)
      const result = await createPracticePID(projectId, formData)
      if (result.success) {
        navigate(`/simulator/practice-pids/${result.data.id}?projectId=${projectId}`)
      } else {
        alert('Error: ' + result.error)
      }
    } catch (error) {
      console.error('Error creating PID:', error)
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
      <h1 className="text-3xl font-bold text-gray-900 dark:text-white mb-6">Create Practice PID</h1>
      <DetailAuditTabList activeTab={formTab} onChange={setFormTab} />
      {formTab === 'audit' ? (
        <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-6">
          <p className="text-sm text-gray-500 dark:text-gray-400">Audit details appear after this PID is saved.</p>
        </div>
      ) : (
      <FieldHelpScope helpKeys={['pid_title', 'pid_description'].map((name) => `sim.practice_project_initiation_documents.${name}`)}>
      <form onSubmit={handleSubmit} className="bg-white dark:bg-gray-800 rounded-lg shadow p-6 space-y-6">
        <div>
          <FieldLabelWithHelp helpKey="sim.practice_project_initiation_documents.pid_title" htmlFor="practice-pid-title" className="block text-sm font-medium mb-2 text-gray-700 dark:text-gray-300" required>PID Title *</FieldLabelWithHelp>
          <input id="practice-pid-title" type="text" required value={formData.pid_title} onChange={(e) => setFormData({ ...formData, pid_title: e.target.value })} className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white" />
        </div>
        <div>
          <FieldLabelWithHelp helpKey="sim.practice_project_initiation_documents.pid_description" htmlFor="practice-pid-description" className="block text-sm font-medium mb-2 text-gray-700 dark:text-gray-300">Description</FieldLabelWithHelp>
          <textarea id="practice-pid-description" value={formData.pid_description} onChange={(e) => setFormData({ ...formData, pid_description: e.target.value })} rows={4} className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white" />
        </div>
        <div className="flex justify-end gap-4">
          <button type="button" onClick={() => navigate(-1)} className="px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700">Cancel</button>
          <button type="submit" disabled={loading} className="px-4 py-2 bg-blue-600 text-white rounded-lg disabled:opacity-50">{loading ? 'Creating...' : 'Create PID'}</button>
        </div>
      </form>
      </FieldHelpScope>
      )}
    </div>
  )
}
