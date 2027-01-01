/**
 * v1374 — /platform/billing/accounting/connected: where Xero / Sage send the person back after signing in
 * (LEDGER_REDIRECT_URL). Hands the code and state to ledger-connect, which checks the state belongs to this person,
 * stores the sealed tokens and reads the ledger's lists; then offers the way on to the Mapping tab.
 */
import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import * as api from '@nidus/shared/accounting/accountingService.js'
import { BackButton, ErrorLine, PageTitle, muted, panel, primaryBtn, secondaryBtn } from './common.jsx'

export default function ConnectedPage() {
  const { db, app } = useAppConfig()
  const [params] = useSearchParams()
  const [state, setState] = useState(() => {
    if (params.get('error') || !params.get('code') || !params.get('state')) {
      return { loading: false, result: null, error: params.get('error') === 'access_denied' ? 'The sign-in was cancelled in the ledger.' : api.reasonText('state_invalid') }
    }
    return { loading: true, result: null, error: '' }
  })
  const started = useRef(false)

  useEffect(() => {
    if (started.current) return
    started.current = true
    const code = params.get('code')
    const ledgerState = params.get('state')
    if (params.get('error') || !code || !ledgerState) return
    api.finishSignIn(db, code, ledgerState)
      .then((result) => setState({ loading: false, result, error: '' }))
      .catch((e) => setState({ loading: false, result: null, error: e.message }))
  }, [db, params])

  const r = state.result
  return (
    <div className="w-full px-3 sm:px-4 lg:px-5 xl:px-6 py-6 space-y-4 text-gray-900 dark:text-gray-100">
      <BackButton />
      <PageTitle title="Ledger connection" />
      <div className={`${panel} p-6 space-y-3 max-w-xl`}>
        {state.loading && <p className={`text-sm ${muted}`}>Finishing the sign-in…</p>}
        <ErrorLine message={state.error} />
        {r && (
          <>
            <p className="text-sm text-green-800 dark:text-green-200">
              Connected (<span className="font-mono">{r.reference}</span>). {r.lists ? `${r.lists} accounts, tax rates and tracking codes were read.` : 'The ledger lists could not be read yet; use Read ledger lists on the Connections tab.'}
            </p>
            {r.base_currency && <p className={`text-sm ${muted}`}>The ledger's base currency is {r.base_currency}.</p>}
            {r.requeued > 0 && <p className={`text-sm ${muted}`}>{r.requeued} record{r.requeued === 1 ? ' that was' : 's that were'} waiting for this connection {r.requeued === 1 ? 'is' : 'are'} being sent again.</p>}
          </>
        )}
        {!state.loading && (
          <div className="flex flex-wrap gap-2">
            {r && <Link className={primaryBtn} to={`${api.accountingPath(app, 'mapping')}&connection=${r.connection_id}`}>Finish the mapping</Link>}
            <Link className={secondaryBtn} to={api.accountingPath(app, 'connections')}>Connections</Link>
          </div>
        )}
      </div>
    </div>
  )
}
