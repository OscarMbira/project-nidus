/**
 * v1370 — choose one of my projects for a quick update / the status history. The list comes from the server
 * (mobile_approvals_my_projects: projects I am on, module on). ?projectId= may hold the project code or id (rule
 * 16.1); it is resolved only within that list and rewritten to the code once known.
 */
import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { useCurrentProject } from '@nidus/shared/hooks/useCurrentProject'
import * as api from '@nidus/shared/mobileApprovals/mobileApprovalsService.js'
import SelectField from '../SelectField.jsx'

/** Pure: which project a key (code or id) names in the list. */
export function pickProject(projects, key, fallbackId = null) {
  const list = projects || []
  if (key) {
    const k = String(key).toLowerCase()
    const hit = list.find((p) => String(p.id).toLowerCase() === k || String(p.code || '').toLowerCase() === k)
    if (hit) return hit
  }
  if (fallbackId) {
    const hit = list.find((p) => p.id === fallbackId)
    if (hit) return hit
  }
  return list.length === 1 ? list[0] : null
}

/** `loader(db)` lists the projects (default: mobile_approvals_my_projects); other modules pass their own (v1372). */
export function useMyProjects(enabled, preferredId = null, loader = api.getMyProjects) {
  const { db } = useAppConfig()
  const [params, setParams] = useSearchParams()
  const { currentProjectId } = useCurrentProject()
  const [projects, setProjects] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!enabled || !db) return undefined
    let cancelled = false
    loader(db).then((rows) => { if (!cancelled) setProjects(rows) }).catch((e) => { if (!cancelled) setError(e.message) })
    return () => { cancelled = true }
  }, [enabled, db, loader])

  const key = params.get('projectId')
  const chosen = useMemo(() => pickProject(projects, key || preferredId, currentProjectId), [projects, key, preferredId, currentProjectId])

  // Self-correct ?projectId= to the friendly code.
  useEffect(() => {
    if (!chosen) return
    const friendly = chosen.code || chosen.id
    if (key === friendly) return
    const next = new URLSearchParams(params)
    next.set('projectId', friendly)
    setParams(next, { replace: true })
  }, [chosen, key, params, setParams])

  const choose = (id) => {
    const p = (projects || []).find((x) => x.id === id)
    const next = new URLSearchParams(params)
    if (p) next.set('projectId', p.code || p.id)
    else next.delete('projectId')
    setParams(next, { replace: true })
  }

  return { projects, chosen, choose, error, loading: enabled && projects === null && !error }
}

export default function ProjectPicker({ id = 'ma-project', projects, value, onChange, disabled }) {
  const options = (projects || []).map((p) => ({ value: p.id, label: p.code && p.code !== p.name ? `${p.code} — ${p.name}` : p.name }))
  return (
    <SelectField
      id={id}
      options={options}
      value={value || ''}
      onChange={(v) => onChange(v)}
      placeholder="Choose a project…"
      searchPlaceholder="Search projects…"
      disabled={disabled}
      required
    />
  )
}
