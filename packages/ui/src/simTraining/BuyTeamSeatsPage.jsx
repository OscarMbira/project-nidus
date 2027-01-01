/**
 * v1373 — buy a training team, renew it, or add seats (T9, T9a): Paynow checkout.
 * /simulator/practice-training-team/buy[?action=renew|add_seats&team=<id>]
 * The price shown comes from the server (sim.tb_price_quote); the Paynow webhook checks the paid amount against the
 * same sum before the team changes (public.sim_team_apply_payment).
 */
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import * as api from '@nidus/shared/simTraining/trainingService.js'
import FieldLabelWithHelp from '../FieldLabelWithHelp.jsx'
import SelectField from '../SelectField.jsx'
import {
  BackButton, ErrorLine, ModuleOff, PageTitle, Section, inputClass, muted, panel, primaryBtn, useDates, useHelpSchema,
  useTrainingLoad,
} from './common.jsx'

const TITLES = { buy: 'Buy team seats', renew: 'Renew training team', add_seats: 'Add seats' }
const CYCLES = [{ value: 'monthly', label: 'Monthly' }, { value: 'yearly', label: 'Yearly' }]

export default function BuyTeamSeatsPage() {
  const { db } = useAppConfig()
  const schema = useHelpSchema()
  const dates = useDates(null)
  const [params] = useSearchParams()
  const action = ['renew', 'add_seats'].includes(params.get('action')) ? params.get('action') : 'buy'
  const teamId = action === 'buy' ? null : params.get('team')
  const mine = useTrainingLoad((d) => api.getMyTeams(d), [])
  const team = (mine.data?.teams || []).find((t) => t.id === teamId) || null
  const min = mine.data?.settings?.min_seats || 1
  const [seats, setSeats] = useState('')
  const [cycle, setCycle] = useState('monthly')
  const [name, setName] = useState('')
  const [quote, setQuote] = useState(null)
  const [quoteError, setQuoteError] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const seatCount = action === 'renew' ? team?.seat_limit : Number(seats || (action === 'buy' ? min : 1))

  useEffect(() => {
    if (!mine.data || (action !== 'buy' && !team)) return undefined
    let cancelled = false
    const timer = setTimeout(() => {
      api.getPriceQuote(db, action, seatCount, cycle, teamId)
        .then((q) => { if (!cancelled) { setQuote(q); setQuoteError('') } })
        .catch((e) => { if (!cancelled) { setQuote(null); setQuoteError(e.message) } })
    }, 300)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [db, mine.data, team, action, seatCount, cycle, teamId])

  if (mine.loading && !mine.data) return <div className={`p-8 ${muted}`}>Loading…</div>
  if (mine.moduleOff) return <div className="px-4 py-6 max-w-3xl mx-auto"><BackButton /><ModuleOff /></div>
  if (action !== 'buy' && (!team || team.role !== 'owner')) {
    return (
      <div className="px-4 py-6 max-w-3xl mx-auto">
        <BackButton />
        <ErrorLine message={mine.error} />
        <p className={`text-sm ${muted}`}>Only the team owner can {action === 'renew' ? 'renew the team' : 'add seats'}.</p>
      </div>
    )
  }

  const pay = async () => {
    setError('')
    if (action === 'buy' && name.trim().length > 120) { setError(api.REASON_TEXT.name_invalid); return }
    setBusy(true)
    try {
      const res = await api.startTeamCheckout(db, { quote, teamId, teamName: action === 'buy' ? (name.trim() || null) : null })
      window.location.assign(res.checkoutUrl)
    } catch (e) {
      setError(e.message)
      setBusy(false)
    }
  }

  const helpKeys = [`${schema}.team_subscriptions.seat_limit`, `${schema}.team_subscriptions.billing_cycle`, `${schema}.team_subscriptions.team_name`]
  const priceLines = mine.data?.prices || []

  return (
    <div className="text-gray-900 dark:text-gray-100 px-4 py-6">
      <div className="max-w-2xl mx-auto space-y-4">
        <BackButton label="Back" />
        <PageTitle title={TITLES[action]} subtitle={team ? `${team.name} · ${team.seat_limit} seats · paid until ${dates.date(team.expires_at)}` : 'Seats are paid per learner.'} />
        <ErrorLine message={error || mine.error} />

        {action === 'buy' && priceLines.length > 0 && (
          <div className={`${panel} p-4 text-sm text-gray-700 dark:text-gray-300`}>
            {priceLines.map((p) => (
              <div key={p.billing_cycle}>{p.billing_cycle === 'yearly' ? 'Yearly' : 'Monthly'}: {p.currency} {Number(p.price_per_seat).toFixed(2)} per seat</div>
            ))}
            <div className={`text-xs ${muted} mt-1`}>A new team needs at least {min} seats. You can add seats later; you pay for the days left in the period.</div>
          </div>
        )}

        <FieldHelpScope helpKeys={helpKeys} formKey="training-team-buy">
          <fieldset disabled={busy} className={`${panel} p-4 grid gap-4 sm:grid-cols-2`}>
            <legend className="sr-only">{TITLES[action]}</legend>
            {action === 'buy' && (
              <div className="sm:col-span-2">
                <FieldLabelWithHelp helpKey={`${schema}.team_subscriptions.team_name`} htmlFor="tb-buy-name" className="block text-sm font-medium mb-1">Team name</FieldLabelWithHelp>
                <input id="tb-buy-name" className={inputClass} maxLength={120} placeholder="Training team" value={name} onChange={(e) => setName(e.target.value)} />
              </div>
            )}
            {action !== 'renew' && (
              <div>
                <FieldLabelWithHelp helpKey={`${schema}.team_subscriptions.seat_limit`} htmlFor="tb-buy-seats" className="block text-sm font-medium mb-1" required>{action === 'add_seats' ? 'Seats to add' : 'Seats'}</FieldLabelWithHelp>
                <input id="tb-buy-seats" type="number" min={action === 'buy' ? min : 1} max={5000} step={1} className={inputClass} placeholder={String(action === 'buy' ? min : 1)} value={seats} onChange={(e) => setSeats(e.target.value)} />
              </div>
            )}
            {action === 'buy' && (
              <div>
                <FieldLabelWithHelp helpKey={`${schema}.team_subscriptions.billing_cycle`} htmlFor="tb-buy-cycle" className="block text-sm font-medium mb-1" required>Pay</FieldLabelWithHelp>
                <SelectField id="tb-buy-cycle" forceNative options={CYCLES} value={cycle} onChange={setCycle} />
              </div>
            )}
            {action === 'renew' && <p className="sm:col-span-2 text-sm">Renews {team.seat_limit} seats for another {team.billing_cycle === 'yearly' ? 'year' : 'month'}. To change the number of seats, add seats after renewing.</p>}
          </fieldset>
        </FieldHelpScope>

        <Section title="To pay">
          {quote ? (
            <div className="space-y-1 text-sm">
              <div className="text-2xl font-semibold tabular-nums">{quote.currency} {Number(quote.amount).toFixed(2)}</div>
              <div className={muted}>
                {quote.seats} seats × {quote.currency} {Number(quote.price_per_seat).toFixed(2)}
                {quote.action === 'add_seats' ? ` × ${quote.days_left} of ${quote.period_days} days left` : ` (${quote.billing_cycle})`}
              </div>
            </div>
          ) : <p className={`text-sm ${quoteError ? 'text-red-600 dark:text-red-400' : muted}`}>{quoteError || 'Working out the price…'}</p>}
          <button type="button" className={primaryBtn} disabled={busy || !quote} onClick={pay}>{busy ? 'Opening Paynow…' : 'Pay with Paynow'}</button>
          <p className={`text-xs ${muted}`}>You are taken to Paynow to pay, then back here. The team changes as soon as the payment is confirmed.</p>
        </Section>
      </div>
    </div>
  )
}
