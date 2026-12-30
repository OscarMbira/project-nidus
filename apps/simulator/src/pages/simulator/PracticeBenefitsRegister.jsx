/**
 * Practice Benefits Register (Simulator) — v1368: lists the practice benefits of the learner's practice projects
 * (sim.practice_benefits), with routed create / view / edit pages (rule 65). Benefits Review Plans stay on their
 * own pages. A benefit handed over on "Closing a project" is then measured from My benefits.
 * Route: /simulator/benefits/register
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { FileText, Plus, Target, TrendingUp } from 'lucide-react'
import { RowActionButton } from '@nidus/ui'
import SimpleRecordList from '@nidus/ui/SimpleRecordList'
import { useConfirmDialog } from '@nidus/ui/ConfirmDialog'
import { useSuccessModal } from '@nidus/shared/hooks/useSuccessModal'
import { useRegionalFormatSettings } from '@nidus/shared/hooks/useRegionalFormatSettings'
import { formatRegionalDate, formatRegionalNumber } from '@nidus/shared/utils/formatRegionalSettings'
import {
  CATEGORY_OPTIONS,
  FREQUENCY_OPTIONS,
  STATUS_OPTIONS,
  deletePracticeBenefit,
  listPracticeBenefits,
} from '../../services/sim/practiceBenefitRecordsService'

const labelOf = (options, v) => options.find((o) => o.value === v)?.label || (v ? String(v).replace(/_/g, ' ') : '—')

export default function PracticeBenefitsRegister() {
  const navigate = useNavigate()
  const fmt = useRegionalFormatSettings(null)
  const { confirm, dialog } = useConfirmDialog()
  const { showSuccess, modal } = useSuccessModal()
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      setRows(await listPracticeBenefits())
      setError('')
    } catch (e) {
      setError(e.message || 'Could not load the practice benefits.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    // Load after the effect returns (state is set in the callback, not in the effect body).
    let cancelled = false
    Promise.resolve().then(() => { if (!cancelled) load() })
    return () => { cancelled = true }
  }, [load])

  const refOf = (r) => r.benefit_code || r.id
  const remove = async (r) => {
    const ok = await confirm({
      title: 'Delete this practice benefit?',
      message: `"${r.benefit_name}" will be removed from the register.`,
      confirmLabel: 'Delete',
      danger: true,
    })
    if (!ok) return
    try {
      await deletePracticeBenefit(r.id)
      await load()
      showSuccess({ recordId: refOf(r), operation: 'deleted', message: 'The practice benefit is deleted.' })
    } catch (e) {
      setError(e.message)
    }
  }

  const columns = useMemo(() => [
    { key: 'benefit_name', label: 'Benefit', primary: true },
    { key: 'benefit_code', label: 'ID', render: (r) => <span className="font-mono text-blue-600 dark:text-blue-400">{r.benefit_code || '—'}</span> },
    { key: 'project', label: 'Practice project', sortValue: (r) => r.practice_projects?.project_name || '', render: (r) => r.practice_projects?.project_name || '—' },
    { key: 'benefit_category', label: 'Category', sortValue: (r) => labelOf(CATEGORY_OPTIONS, r.benefit_category), render: (r) => labelOf(CATEGORY_OPTIONS, r.benefit_category) },
    {
      key: 'values', label: 'Baseline → target', sortValue: (r) => Number(r.target_value) || 0,
      render: (r) => `${r.baseline_value ?? '—'} → ${r.target_value ?? '—'}${r.measurement_unit ? ` ${r.measurement_unit}` : ''}`,
    },
    { key: 'current_value', label: 'Current', sortValue: (r) => Number(r.current_value) || 0, render: (r) => (r.current_value === null ? '—' : formatRegionalNumber(Number(r.current_value), fmt)) },
    { key: 'tracking_frequency', label: 'Measure', sortValue: (r) => labelOf(FREQUENCY_OPTIONS, r.tracking_frequency), render: (r) => labelOf(FREQUENCY_OPTIONS, r.tracking_frequency) },
    { key: 'expected_realization_date', label: 'Expected by', sortValue: (r) => r.expected_realization_date || '', render: (r) => (r.expected_realization_date ? formatRegionalDate(r.expected_realization_date, fmt) : '—') },
    { key: 'benefit_status', label: 'Status', sortValue: (r) => labelOf(STATUS_OPTIONS, r.benefit_status), render: (r) => labelOf(STATUS_OPTIONS, r.benefit_status) },
    {
      key: 'actions', label: 'Actions', sortValue: () => '',
      render: (r) => (
        <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()} role="presentation">
          <RowActionButton variant="view" label="View" onClick={() => navigate(`/simulator/benefits/${encodeURIComponent(refOf(r))}`)} />
          <RowActionButton variant="edit" label="Edit" onClick={() => navigate(`/simulator/benefits/${encodeURIComponent(refOf(r))}/edit`)} />
          <RowActionButton variant="delete" label="Delete" onClick={() => remove(r)} />
        </div>
      ),
    },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [fmt])

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900 text-gray-900 dark:text-gray-100">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <div className="flex items-center gap-3 mb-2">
              <Target className="h-8 w-8 text-blue-500" />
              <h1 className="text-3xl font-bold text-gray-900 dark:text-gray-100">Benefits Register</h1>
            </div>
            <p className="text-gray-600 dark:text-gray-400">
              The benefits your practice projects should bring. Hand them over on Closing a project, then measure them from My benefits.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => navigate('/simulator/benefits/create')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 text-white hover:bg-blue-700">
              <Plus className="h-4 w-4" /> New practice benefit
            </button>
            <button type="button" onClick={() => navigate('/simulator/benefits/my-benefits')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-100 hover:bg-gray-50 dark:hover:bg-gray-700">
              <TrendingUp className="h-4 w-4" /> My benefits
            </button>
            <button type="button" onClick={() => navigate('/simulator/practice-benefits-review-plans')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-100 hover:bg-gray-50 dark:hover:bg-gray-700">
              <FileText className="h-4 w-4" /> Benefits Review Plans
            </button>
          </div>
        </div>
        {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
        <SimpleRecordList
          pageId="sim-practice-benefits-register"
          columns={columns}
          rows={rows}
          loading={loading}
          emptyText="No practice benefits yet. Add the benefits your practice project should bring."
          searchPlaceholder="Search practice benefits…"
          exportBaseName="Practice benefits register"
          rowKey={(r) => r.id}
          onRowClick={(r) => navigate(`/simulator/benefits/${encodeURIComponent(refOf(r))}`)}
        />
      </div>
      {dialog}
      {modal}
    </div>
  )
}
