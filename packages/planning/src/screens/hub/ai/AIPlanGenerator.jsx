import { useState } from 'react'

import toast from 'react-hot-toast'
import { usePlanningProjectId } from '../../../hooks/usePlanningProjectId.js'
import { platformDb } from '@nidus/supabase'
import * as api from '../../../services/platform/planAIService'
import * as simApi from '../../../services/sim/simPlanAIService'
import { usePlanning } from '@nidus/planning/context/PlanningContext.jsx'
import FieldLabelWithHelp from '@nidus/ui/FieldLabelWithHelp'

const TEMPLATES = ['software', 'banking', 'infrastructure', 'construction', 'product_launch', 'consulting']

export default function AIPlanGenerator() {
  const isSim = usePlanning().isSim
  const ProjectBar = usePlanning().ProjectBar
  const projectId = usePlanningProjectId()
  const [prompt, setPrompt] = useState('')
  const [industry, setIndustry] = useState('software')
  const [busy, setBusy] = useState(false)

  const run = async () => {
    if (!projectId || !prompt.trim()) {
      toast.error('Select a project and enter a prompt.')
      return
    }
    setBusy(true)
    try {
      const {
        data: { user },
      } = await platformDb.auth.getUser()
      if (isSim) {
        await simApi.generatePlan({
          prompt: prompt.trim(),
          industryTemplate: industry,
          practiceProjectId: projectId,
          authUserId: user?.id ?? null,
        })
      } else {
        const { data: proj } = await platformDb.from('projects').select('account_id').eq('id', projectId).single()
        await api.generatePlan({
          prompt: prompt.trim(),
          industryTemplate: industry,
          projectId,
          organisationId: proj.account_id,
          createdByProfileId: null,
        })
      }
      toast.success('AI session saved — review generated content in project history.')
      setPrompt('')
    } catch (e) {
      toast.error(e?.message || 'Generation failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="text-gray-900 dark:text-gray-100 px-4 py-6">
      <div className="max-w-2xl mx-auto">
        <h1 className="text-xl font-semibold text-gray-900 dark:text-white mb-2">AI plan generator</h1>
        <ProjectBar isSim={isSim} />
        <p className="text-gray-500 dark:text-gray-400 text-sm mt-2">
          Uses Edge Function <code className="text-gray-500 dark:text-gray-400">plan-ai-generate</code> when deployed. Sessions are stored for review.
        </p>
        {!projectId && <p className="text-amber-400/90 text-sm mt-4">Select a project.</p>}
        {projectId && (
          <div className="mt-6 space-y-4">
            <div>
              <FieldLabelWithHelp helpKey="public.ai_plan_requests.industry_template" htmlFor="fh-ai-plan-requests-industry-template" className="block text-sm text-gray-500 dark:text-gray-400 mb-1">Industry template</FieldLabelWithHelp>
              <select id="fh-ai-plan-requests-industry-template"
                value={industry}
                onChange={(e) => setIndustry(e.target.value)}
                className="w-full rounded-lg bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-600 px-3 py-2"
              >
                {TEMPLATES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <FieldLabelWithHelp helpKey="public.ai_plan_requests.description" htmlFor="fh-ai-plan-requests-description" className="block text-sm text-gray-500 dark:text-gray-400 mb-1">Describe the plan you need</FieldLabelWithHelp>
              <textarea id="fh-ai-plan-requests-description"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                rows={6}
                className="w-full rounded-lg bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-600 px-3 py-2 text-sm"
                placeholder="E.g. Phase 1 design, Phase 2 build, key milestones for go-live…"
              />
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={run}
              className="rounded-lg bg-violet-600 hover:bg-violet-700 disabled:opacity-50 text-white px-4 py-2 text-sm"
            >
              {busy ? 'Working…' : 'Generate & save session'}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
