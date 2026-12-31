/**
 * v1371 — a client or donor portal (extends the v963 portal page, P1). Tabs: Details (audience, sections, guests),
 * Evidence, Sign-off, Reports, Risks & issues, Activity (Platform, project manager / PMO admin) and Audit details.
 * Route :id is the portal's name in the address (portal_slug, rule 16.3) or its id.
 * Without the portal_evidence module only Details and Audit details show (the v963 set-up keeps working).
 * Platform: pm/settings/client-portal/:id · pmo/admin/client-portals/:id
 * Simulator: simulator/practice-client-portal/:id (v1734; + the pm/ and pmo/ mirrors)
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Eye, Pencil, Users } from 'lucide-react'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import { useSuccessModal } from '@nidus/shared/hooks/useSuccessModal'
import { getTeamState, listPortalSections, resolvePortal, setSectionVisible, signoffLabel } from '@nidus/shared/portalEvidence/portalService.js'
import DetailAuditTabList from '../DetailAuditTabList.jsx'
import AuditDetailsPanel from '../AuditDetailsPanel.jsx'
import AuditCard from '../AuditCard.jsx'
import AuditField from '../AuditField.jsx'
import FieldLabelWithHelp from '../FieldLabelWithHelp.jsx'
import ExportRecordMenu from '../ExportRecordMenu.jsx'
import { useConfirmDialog } from '../ConfirmDialog.jsx'
import EvidenceTab from './EvidenceTab.jsx'
import SignoffTab from './SignoffTab.jsx'
import ReportsTab from './ReportsTab.jsx'
import SharedItemsTab from './SharedItemsTab.jsx'
import ActivityTab from './ActivityTab.jsx'
import { BackButton, Chip, ErrorLine, ModuleOff, PageTitle, milestoneStatusLabel, muted, panel, secondaryBtn, useDates, useHelpSchema } from './common.jsx'

/** Sections of the v963 portal when the module is off (no catalogue then). */
const BASIC_SECTIONS = [
  { key: 'overview', label: 'Overview' },
  { key: 'milestones', label: 'Milestones' },
  { key: 'risks_issues', label: 'Risks & issues' },
  { key: 'evidence', label: 'Evidence' },
  { key: 'invoices', label: 'Invoices' },
]

export default function ClientPortalWorkspace() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { db, app } = useAppConfig()
  const sim = app === 'simulator'
  const schema = useHelpSchema()
  const { showSuccess, modal } = useSuccessModal()
  const { confirm, dialog } = useConfirmDialog()
  const [portal, setPortal] = useState(undefined)
  const [sections, setSections] = useState([])
  const [state, setState] = useState(null)
  const [moduleOff, setModuleOff] = useState(false)
  const [tab, setTab] = useState('details')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const dates = useDates(sim ? null : portal?.project_id)

  const load = useCallback(async () => {
    setError('')
    try {
      const p = await resolvePortal(db, id)
      setPortal(p)
      if (!p) return
      const [secs, team] = await Promise.all([
        listPortalSections(db, p.id),
        getTeamState(db, p.id).catch((e) => {
          if (e.reason === 'module_off') return null
          throw e
        }),
      ])
      setSections(secs)
      setState(team)
      setModuleOff(team === null)
    } catch (e) {
      setError(e.message)
      setPortal((prev) => (prev === undefined ? null : prev))
    }
  }, [db, id])

  useEffect(() => {
    let cancelled = false
    Promise.resolve().then(() => { if (!cancelled) load() })
    return () => { cancelled = true }
  }, [load])

  /** Runs one change, reloads the page and shows the success modal; returns true when it worked. */
  const run = useCallback(async (fn, success) => {
    setError('')
    setBusy(true)
    try {
      const res = await fn()
      await load()
      if (success) showSuccess(typeof success === 'function' ? success(res) : success)
      return true
    } catch (e) {
      setError(e.message)
      return false
    } finally {
      setBusy(false)
    }
  }, [load, showSuccess])

  const catalogue = state?.section_catalogue?.length ? state.section_catalogue : BASIC_SECTIONS
  const visible = useMemo(() => new Set(sections.filter((s) => s.is_visible).map((s) => s.section_key)), [sections])
  const canManage = state ? state.can_manage : true
  const party = state?.wording?.party || 'Client'

  const toggleSection = (section, index) => run(
    () => setSectionVisible(db, portal.id, sections, { key: section.key, label: section.label, sortOrder: section.sort_order ?? index }, !visible.has(section.key)),
    null,
  )

  const tabs = useMemo(() => {
    if (moduleOff || !state) return [{ value: 'details', label: 'Details' }, { value: 'audit', label: 'Audit details' }]
    return [
      { value: 'details', label: 'Details' },
      { value: 'evidence', label: state.wording?.evidence || 'Evidence' },
      { value: 'signoff', label: 'Sign-off' },
      { value: 'reports', label: state.wording?.reports || 'Reports' },
      { value: 'risks_issues', label: state.wording?.risks_issues || 'Risks & issues' },
      ...(!sim && state.can_manage ? [{ value: 'activity', label: 'Activity' }] : []),
      { value: 'audit', label: 'Audit details' },
    ]
  }, [moduleOff, state, sim])

  if (portal === undefined) return <div className={`p-8 ${muted}`}>Loading…</div>
  if (!portal) {
    return (
      <div className="px-4 py-6 max-w-5xl mx-auto">
        <BackButton />
        <ErrorLine message={error} />
        <p className={`text-sm ${muted}`}>This portal could not be found, or you are not on its project.</p>
      </div>
    )
  }

  const guests = state?.guests || []
  const activeGuests = guests.filter((g) => g.status === 'active').length
  const audienceLabel = portal.audience === 'donor' ? 'Donor' : 'Client'
  const milestoneRows = (state?.milestones || []).map((m) => {
    const so = state.signoffs.find((x) => x.milestone_id === m.id && x.status !== 'withdrawn')
    return [m.name, milestoneStatusLabel(m.status), so ? signoffLabel(so, state.wording) : '—']
  })
  const exportSections = [
    {
      title: 'Portal',
      fields: [
        { key: 'name', label: 'Portal', fact: true },
        { key: 'audience', label: 'Audience', fact: true },
        { key: 'status', label: 'Status', fact: true },
        { key: 'guests', label: 'Active guests', fact: true },
        { key: 'sections', label: 'Sections shown' },
      ],
    },
    ...(state ? [{
      title: 'Milestone sign-off',
      fields: [{ key: 'milestones', label: 'Milestones', table: { headers: ['Milestone', 'Status', 'Sign-off'], rows: milestoneRows } }],
    }] : []),
  ]
  const exportRecord = {
    name: portal.portal_name,
    audience: audienceLabel,
    status: portal.is_active ? 'Active' : 'Inactive',
    guests: String(activeGuests),
    sections: catalogue.filter((c) => visible.has(c.key)).map((c) => c.label).join('\n'),
    milestones: milestoneRows.map((r) => r.join(' · ')).join('\n'),
  }
  const tabProps = { portal, state, dates, run, confirm }

  return (
    <div className="text-gray-900 dark:text-gray-100 px-4 py-6">
      <div className="max-w-6xl mx-auto space-y-4">
        <BackButton label="Back" />
        <PageTitle title={portal.portal_name} subtitle={`${audienceLabel} portal`}>
          <button type="button" className={secondaryBtn} onClick={() => navigate('guests')}><Users className="h-4 w-4" aria-hidden="true" /> Guests</button>
          {canManage && <button type="button" className={secondaryBtn} onClick={() => navigate('edit')}><Pencil className="h-4 w-4" aria-hidden="true" /> Edit</button>}
          {!sim && <button type="button" className={secondaryBtn} onClick={() => navigate(`/platform/billing/portal?projectId=${portal.project_id}`)}>Invoices</button>}
          {sim && state && <button type="button" className={secondaryBtn} onClick={() => navigate('preview')}><Eye className="h-4 w-4" aria-hidden="true" /> View as {party.toLowerCase()}</button>}
          <ExportRecordMenu sections={exportSections} record={exportRecord} baseFilename={`Portal ${portal.portal_name}`} />
        </PageTitle>
        {moduleOff && <ModuleOff />}
        <ErrorLine message={error} />
        <DetailAuditTabList activeTab={tab} onChange={setTab} tabs={tabs} ariaLabel="Portal sections" />

        {tab === 'details' && (
          <FieldHelpScope helpKeys={[`${schema}.client_portals.audience`, `${schema}.client_portals.sections`]} formKey="portal-details">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className={`${panel} p-4 space-y-3`}>
                <div>
                  <p className={`text-xs uppercase ${muted}`}>Status</p>
                  <Chip tone={portal.is_active ? 'green' : 'grey'}>{portal.is_active ? 'Active' : 'Inactive'}</Chip>
                </div>
                <div>
                  <FieldLabelWithHelp helpKey={`${schema}.client_portals.audience`} className={`text-xs uppercase ${muted}`}>Audience</FieldLabelWithHelp>
                  <p className="text-sm">{audienceLabel} — the portal uses {audienceLabel.toLowerCase()} wording.</p>
                </div>
                {state && (
                  <div>
                    <p className={`text-xs uppercase ${muted}`}>Guests</p>
                    <p className="text-sm">{activeGuests} active of {state.limits?.max_guests} allowed</p>
                  </div>
                )}
                {!sim && <p className={`text-xs ${muted}`}>Guests open the portal with the personal link in their invitation email and a code sent each visit.</p>}
              </div>
              <fieldset className={`${panel} p-4 space-y-2`} disabled={!canManage || busy}>
                <legend className="sr-only">Sections</legend>
                <FieldLabelWithHelp helpKey={`${schema}.client_portals.sections`} className="text-sm font-semibold">Sections shown to guests</FieldLabelWithHelp>
                {catalogue.map((section, index) => (
                  <label key={section.key} className="flex items-start gap-3 py-1 text-sm" data-help="exempt">
                    <input type="checkbox" className="h-4 w-4 mt-0.5" checked={visible.has(section.key)} onChange={() => toggleSection(section, index)} />
                    <span>
                      {section.label}
                      {section.description && <span className={`block text-xs ${muted}`}>{section.description}</span>}
                    </span>
                  </label>
                ))}
              </fieldset>
            </div>
          </FieldHelpScope>
        )}
        {tab === 'evidence' && state && <EvidenceTab {...tabProps} />}
        {tab === 'signoff' && state && <SignoffTab {...tabProps} />}
        {tab === 'reports' && state && <ReportsTab {...tabProps} />}
        {tab === 'risks_issues' && state && <SharedItemsTab {...tabProps} />}
        {tab === 'activity' && state && <ActivityTab portal={portal} dates={dates} />}
        {tab === 'audit' && (
          <AuditDetailsPanel description="Who created or changed this portal.">
            <AuditCard title="Identity">
              <AuditField label="Portal" value={portal.portal_name} />
              <AuditField label="Address name" value={portal.portal_slug} />
            </AuditCard>
            <AuditCard title="Classification">
              <AuditField label="Audience" value={audienceLabel} />
              <AuditField label="Status" value={portal.is_active ? 'Active' : 'Inactive'} />
            </AuditCard>
            <AuditCard title="Record history">
              <AuditField label="Created" value={dates.when(portal.created_at)} />
              <AuditField label="Last changed" value={dates.when(portal.updated_at)} />
            </AuditCard>
          </AuditDetailsPanel>
        )}
      </div>
      {dialog}
      {modal}
    </div>
  )
}
