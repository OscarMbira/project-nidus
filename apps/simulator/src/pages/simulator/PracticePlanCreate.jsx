/**
 * Practice Plan Create Page
 */

import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { createPracticePlan } from '../../services/sim/practicePlanService'
import DetailAuditTabList from '@nidus/ui/DetailAuditTabList'
import FieldLabelWithHelp from '@nidus/ui/FieldLabelWithHelp'

export default function PracticePlanCreate() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const projectId = searchParams.get('projectId')
  const [loading, setLoading] = useState(false)
  const [formData, setFormData] = useState({
    plan_title: '',
    plan_purpose: '',
    plan_scope: '',
    planned_start_date: '',
    planned_end_date: ''
  })
  const [formTab, setFormTab] = useState('details')

  const handleSubmit = async (e) => {
    e.preventDefault()
    try {
      setLoading(true)
      const result = await createPracticePlan(projectId, formData)
      if (result.success) {
        navigate(`/simulator/practice-plans/${result.data.id}?projectId=${projectId}`)
      } else {
        alert('Error: ' + result.error)
      }
    } catch (error) {
      console.error('Error creating plan:', error)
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
      <h1 className="text-3xl font-bold text-gray-900 dark:text-white mb-6">Create Practice Plan</h1>
      <DetailAuditTabList activeTab={formTab} onChange={setFormTab} />
      {formTab === 'audit' ? (
        <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-6">
          <p className="text-sm text-gray-500 dark:text-gray-400">Audit details appear after this plan is saved.</p>
        </div>
      ) : (
      <form onSubmit={handleSubmit} className="bg-white dark:bg-gray-800 rounded-lg shadow p-6 space-y-6">
        <div>
          <FieldLabelWithHelp helpKey="sim.practice_project_plans.plan_title" htmlFor="fh-practice-project-plans-plan-title" className="block text-sm font-medium mb-2">Plan Title *</FieldLabelWithHelp>
          <input id="fh-practice-project-plans-plan-title" type="text" required value={formData.plan_title} onChange={(e) => setFormData({ ...formData, plan_title: e.target.value })} className="w-full px-3 py-2 border rounded-lg bg-white dark:bg-gray-700" />
        </div>
        <div>
          <FieldLabelWithHelp helpKey="sim.practice_project_plans.plan_purpose" htmlFor="fh-practice-project-plans-plan-purpose" className="block text-sm font-medium mb-2">Plan Purpose *</FieldLabelWithHelp>
          <textarea id="fh-practice-project-plans-plan-purpose" required value={formData.plan_purpose} onChange={(e) => setFormData({ ...formData, plan_purpose: e.target.value })} rows={4} className="w-full px-3 py-2 border rounded-lg bg-white dark:bg-gray-700" />
        </div>
        <div className="flex justify-end gap-4">
          <button type="button" onClick={() => navigate(-1)} className="px-4 py-2 border rounded-lg">Cancel</button>
          <button type="submit" disabled={loading} className="px-4 py-2 bg-blue-600 text-white rounded-lg disabled:opacity-50">{loading ? 'Creating...' : 'Create Plan'}</button>
        </div>
      </form>
      )}
    </div>
  )
}
