/**
 * Practice Programme Dependencies (Simulator)
 * Mirrors Platform Programme Dependencies: search + table of programmes, select one, show dependency map.
 * Route: /simulator/practice-programme/dependencies
 */

import { useState, useEffect, useMemo } from 'react'
import { GitBranch, Search } from 'lucide-react'
import { getPracticeProgrammesForList, getPracticeProgrammeDependencies } from '../../services/sim/practicePortfolioService'
import DependencyMapVisualization from '../../components/programme/DependencyMapVisualization'
import { TableRowNumberHeader, TableRowNumberCell } from '@nidus/ui/Table'
import { getDisplayRowNumber } from '@nidus/shared/utils/tableRowNumberUtils'

export default function PracticeProgrammeDependenciesPage() {
  const [programmes, setProgrammes] = useState([])
  const [selectedProgrammeId, setSelectedProgrammeId] = useState('')
  const [dependencies, setDependencies] = useState([])
  const [listLoading, setListLoading] = useState(true)
  const [dependenciesLoading, setDependenciesLoading] = useState(false)
  const [error, setError] = useState(null)
  const [searchTerm, setSearchTerm] = useState('')

  const filteredProgrammes = useMemo(() => {
    if (!searchTerm.trim()) return programmes
    const q = searchTerm.trim().toLowerCase()
    return programmes.filter(
      (p) =>
        (p.programme_name || '').toLowerCase().includes(q) ||
        (p.programme_code || '').toLowerCase().includes(q)
    )
  }, [programmes, searchTerm])

  useEffect(() => {
    loadProgrammes()
  }, [])

  useEffect(() => {
    if (selectedProgrammeId) {
      loadDependencies(selectedProgrammeId)
    } else {
      setDependencies([])
    }
  }, [selectedProgrammeId])

  const loadProgrammes = async () => {
    try {
      setListLoading(true)
      setError(null)
      const res = await getPracticeProgrammesForList()
      if (res.success) setProgrammes(res.data || [])
      else setProgrammes([])
    } catch (err) {
      console.error('Error loading programmes list:', err)
      setError(err.message || 'Failed to load programmes')
    } finally {
      setListLoading(false)
    }
  }

  const loadDependencies = async (programmeId) => {
    try {
      setDependenciesLoading(true)
      setError(null)
      const data = await getPracticeProgrammeDependencies(programmeId)
      setDependencies(Array.isArray(data) ? data : [])
    } catch (err) {
      console.error('Error loading programme dependencies:', err)
      setError(err.message || 'Failed to load programme dependencies')
    } finally {
      setDependenciesLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="mb-8">
          <div className="flex items-center gap-3 mb-2">
            <GitBranch className="h-8 w-8 text-blue-500" />
            <h1 className="text-3xl font-bold text-gray-900 dark:text-gray-100">Programme Dependencies</h1>
          </div>
          <p className="text-gray-600 dark:text-gray-400">
            Analyse inter‑project dependencies within a practice programme and highlight critical relationships.
          </p>
        </div>

        {error && (
          <div className="mb-4 bg-red-100 dark:bg-red-900/30 border border-red-700 text-red-200 rounded-lg p-4 text-sm">
            {error}
          </div>
        )}

        {/* Search and programmes table */}
        <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-4 mb-6">
          <div className="flex items-center gap-2 mb-4">
            <Search className="h-4 w-4 text-gray-600 dark:text-gray-400" />
            <input
              type="text"
              placeholder="Search programmes by name or code..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-900 dark:text-gray-100 text-sm placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              aria-label="Search programmes"
            />
          </div>
          {listLoading ? (
            <div className="text-center py-8 text-gray-600 dark:text-gray-400 text-sm">
              Loading programmes…
            </div>
          ) : filteredProgrammes.length === 0 ? (
            <div className="text-center py-8 text-gray-500 dark:text-gray-400 text-sm">
              {programmes.length === 0 ? 'No programmes found.' : 'No programmes match your search.'}
            </div>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-gray-200 dark:border-gray-700">
              <table className="min-w-full text-sm">
                <thead>
                  <tr className="text-left text-gray-600 dark:text-gray-400 border-b border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900/50">
                <TableRowNumberHeader className="!normal-case" />
                    <th className="py-3 px-4">Programme name</th>
                    <th className="py-3 px-4">Code</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredProgrammes.map((p, index) => (
                    <tr
                      key={p.id}
                      onClick={() => setSelectedProgrammeId(p.id)}
                      className={`border-b border-gray-700/80 last:border-0 cursor-pointer transition-colors ${
                        selectedProgrammeId === p.id
                          ? 'bg-blue-100 dark:bg-blue-900/30 text-blue-100'
                          : 'hover:bg-gray-100 dark:hover:bg-gray-700/50 text-gray-800 dark:text-gray-200'
                      }`}
                    >
                      <td className="py-3 px-4 font-medium">{p.programme_name || '—'}</td>
                      <td className="py-3 px-4 text-gray-600 dark:text-gray-400">{p.programme_code || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
            Click a row to select a programme and view its dependency map below.
          </p>
        </div>

        {/* Selected programme dependencies */}
        {selectedProgrammeId && (
          <div className="mb-4">
            <h2 className="text-lg font-semibold text-gray-800 dark:text-gray-200 mb-3">Dependency map for selected programme</h2>
            {dependenciesLoading ? (
              <div className="text-center py-12">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-400 mx-auto mb-4" />
                <p className="text-gray-600 dark:text-gray-400">Loading dependencies…</p>
              </div>
            ) : (
              <DependencyMapVisualization dependencies={dependencies} />
            )}
          </div>
        )}
      </div>
    </div>
  )
}
