/**
 * v1371 — on a milestone's page: the latest client or donor sign-off of the milestone (P5), e.g. "Client accepted".
 * Shows nothing when the module is off, the milestone was never sent, or the reader is not on the project.
 */
import { useEffect, useState } from 'react'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { getMilestoneSignoff } from '@nidus/shared/portalEvidence/portalService.js'
import { SignoffBadge, muted } from './common.jsx'

export default function MilestonePortalBadge({ milestoneId }) {
  const { db } = useAppConfig()
  const [signoff, setSignoff] = useState(null)

  useEffect(() => {
    let cancelled = false
    if (!milestoneId || !db) return undefined
    getMilestoneSignoff(db, milestoneId)
      .then((s) => { if (!cancelled) setSignoff(s) })
      .catch(() => { /* the badge is extra information; a failed call shows nothing */ })
    return () => { cancelled = true }
  }, [db, milestoneId])

  if (!signoff) return null
  const party = signoff.status === 'waiting' ? { party: signoff.label } : {}
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm" aria-label="Client sign-off">
      <SignoffBadge signoff={{ ...signoff, label: signoff.status === 'waiting' ? null : signoff.label }} wording={party} />
      {signoff.status !== 'waiting' && signoff.decided_name && (
        <span className={muted}>{signoff.decided_name}{signoff.comment ? `: ${signoff.comment}` : ''}</span>
      )}
      {signoff.portal && <span className={`text-xs ${muted}`}>({signoff.portal})</span>}
    </div>
  )
}
