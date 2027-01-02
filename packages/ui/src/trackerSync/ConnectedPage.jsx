/**
 * v1375 — …/integrations/tracker-sync/connected: where Atlassian sends the person back after signing in to Jira
 * (TRACKER_REDIRECT_URL; Planner: TRACKER_REDIRECT_URL_PLANNER). Hands the code and state to tracker-connect, which
 * checks the state belongs to this person, stores the sealed tokens and reads the projects, item types and statuses.
 */
import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import * as api from '@nidus/shared/trackerSync/trackerSyncService.js'
import { BackButton, ErrorLine, PageTitle, muted, panel, secondaryBtn } from './common.jsx'

export default function ConnectedPage() {
  const { db, app } = useAppConfig()
  const [params] = useSearchParams()
  const [state, setState] = useState(() => {
    if (params.get('error') || !params.get('code') || !params.get('state')) {
      return { loading: false, result: null, error: params.get('error') === 'access_denied' ? 'The sign-in was cancelled in Atlassian.' : api.reasonText('state_invalid') }
    }
    return { loading: true, result: null, error: '' }
  })
  const started = useRef(false)

  useEffect(() => {
    if (started.current) return
    started.current = true
    const code = params.get('code')
    const trackerState = params.get('state')
    if (params.get('error') || !code || !trackerState) return
    api.finishJiraSignIn(db, code, trackerState, app === 'planner' ? 'planner' : 'platform')
      .then((result) => setState({ loading: false, result, error: '' }))
      .catch((e) => setState({ loading: false, result: null, error: e.message }))
  }, [db, app, params])

  const r = state.result
  return (
    <div className="w-full px-3 sm:px-4 lg:px-5 xl:px-6 py-6 space-y-4 text-gray-900 dark:text-gray-100">
      <BackButton />
      <PageTitle title="Tracker connection" />
      <div className={`${panel} p-6 space-y-3 max-w-xl`}>
        {state.loading && <p className={`text-sm ${muted}`}>Finishing the sign-in…</p>}
        <ErrorLine message={state.error} />
        {r && (
          <>
            <p className="text-sm text-green-800 dark:text-green-200">
              Connected (<span className="font-mono">{r.reference}</span>). {r.targets
                ? `${r.targets} projects, item types and statuses were read.`
                : 'The projects could not be read yet; use Refresh projects on the connection.'}
            </p>
            {r.other_sites?.length > 0 && (
              <p className={`text-sm ${muted}`}>This Atlassian account can also reach {r.other_sites.join(', ')}. Add another connection to use a different site.</p>
            )}
            {r.requeued > 0 && <p className={`text-sm ${muted}`}>{r.requeued} waiting change{r.requeued === 1 ? ' is' : 's are'} being sent.</p>}
          </>
        )}
        {!state.loading && (
          <Link className={secondaryBtn} to={api.connectionsPath(app)}>Tracker connections</Link>
        )}
      </div>
    </div>
  )
}
