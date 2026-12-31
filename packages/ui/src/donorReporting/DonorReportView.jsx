/**
 * v1372 — a donor report as guests read it on a client / donor portal (R10): the copy kept at approval, sections in
 * the template's order, with export (rule 38.1 tables) and the donor workbook. No internal names or sign-off details.
 */
import * as api from '@nidus/shared/donorReporting/donorService.js'
import ExportRecordMenu from '../ExportRecordMenu.jsx'
import { Fact, MiniTable, muted, smallBtn } from './common.jsx'

export default function DonorReportView({ model, date = (v) => v || '—', title = 'Donor report' }) {
  if (!model) return null
  const gc = model.grant_currency || model.setup?.grant_currency || ''
  const sc = model.spending_currency || model.setup?.spending_currency || ''
  const full = { ...model, setup: { ...(model.setup || {}), grant_currency: gc, spending_currency: sc } }
  const exportData = api.buildDonorReportExport(full, { date })
  const b = model.beneficiaries || {}

  const block = (s) => {
    if (s.kind === 'summary' || s.kind === 'narrative') {
      return <p className="text-sm whitespace-pre-wrap">{model.narratives?.[s.key] || '—'}</p>
    }
    if (s.kind === 'results') {
      return (
        <MiniTable
          headers={['Indicator', 'Baseline', 'Target', 'This period', 'To date', 'Achieved']}
          numeric={[1, 2, 3, 4, 5]}
          rows={(model.indicators || []).map((i) => [[i.code, i.name].filter(Boolean).join(' '), api.num(i.baseline), api.num(i.target), api.num(i.period_value), api.num(i.to_date), api.pct(i.achieved_pct)])}
        />
      )
    }
    if (s.kind === 'financial') {
      return (
        <>
          <MiniTable
            headers={['Budget line', `Budget (${gc})`, `This period (${gc})`, `To date (${gc})`, 'Spent', 'Note']}
            numeric={[1, 2, 3, 4]}
            rows={(model.spend || []).map((l) => [l.line_name, api.num(l.budget), api.num(l.period_spend_grant), api.num(l.to_date), api.pct(l.pct_spent), l.variance_note || ''])}
          />
          {gc !== sc && model.rate ? <p className={`text-xs ${muted}`}>{`Spent in ${sc} at ${api.num(model.rate, 6)} ${sc} for 1 ${gc}.`}</p> : null}
        </>
      )
    }
    if (s.kind === 'beneficiaries') {
      return (
        <dl className="grid gap-3 grid-cols-2 sm:grid-cols-3">
          <Fact label="Women">{api.num(b.women, 0)}</Fact>
          <Fact label="Men">{api.num(b.men, 0)}</Fact>
          <Fact label="Girls">{api.num(b.girls, 0)}</Fact>
          <Fact label="Boys">{api.num(b.boys, 0)}</Fact>
          <Fact label="Total">{api.num(b.total, 0)}</Fact>
          <Fact label="Of whom with a disability">{api.num(b.disability, 0)}</Fact>
        </dl>
      )
    }
    if (s.kind === 'risks') {
      return <MiniTable headers={['Risk', 'Rating', 'Note']} empty="No high risks." rows={(model.risks || []).map((r) => [r.title, r.level || api.num(r.score, 0), r.note || ''])} />
    }
    return null
  }

  return (
    <div className="space-y-4">
      <dl className="grid gap-3 sm:grid-cols-3">
        <Fact label="Grant">{model.grant?.title}</Fact>
        <Fact label="Donor">{model.grant?.donor || '—'}</Fact>
        <Fact label="Period">{`${date(model.period?.start)} – ${date(model.period?.end)}`}</Fact>
      </dl>
      {(model.sections || []).filter((s) => s.kind !== 'annexes').map((s) => (
        <div key={s.key} className="space-y-2">
          <h3 className="text-sm font-semibold text-gray-900 dark:text-white">{s.label}</h3>
          {block(s)}
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        <ExportRecordMenu sections={exportData.sections.filter((s) => !/annex/i.test(s.title))} record={exportData.record} baseFilename={title} />
        <button type="button" className={smallBtn} onClick={() => api.downloadDonorWorkbook(full, title, { date })}>Workbook</button>
      </div>
    </div>
  )
}
