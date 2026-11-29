/**
 * Practice Product Description List Page
 */

import { useState, useEffect } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Package, Plus } from 'lucide-react'
import { getPracticeProductDescriptions } from '../../services/sim/practiceProductDescriptionService'
import ExportListMenu from '@nidus/ui/ExportListMenu'

import { getDisplayRowNumber } from '@nidus/shared/utils/tableRowNumberUtils'
const PRACTICE_PD_COLUMNS = [
  { key: 'product_title', label: 'Title' },
  { key: 'pd_reference', label: 'Reference' }
]

export default function PracticeProductDescriptionList() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const projectId = searchParams.get('projectId')
  const [products, setProducts] = useState([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (projectId) loadProducts()
  }, [projectId])

  const loadProducts = async () => {
    try {
      setLoading(true)
      const result = await getPracticeProductDescriptions(projectId)
      if (result.success) setProducts(result.data || [])
    } catch (error) {
      console.error('Error loading products:', error)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <div className="mb-6 flex justify-between items-center flex-wrap gap-3">
        <h1 className="text-3xl font-bold text-gray-900 dark:text-white">Practice Product Descriptions</h1>
        <div className="flex gap-2">
          <ExportListMenu columns={PRACTICE_PD_COLUMNS} data={products} baseFilename="PracticeProductDescriptions" disabled={!products.length} />
          <button onClick={() => navigate(`/simulator/practice-product-desc/create?projectId=${projectId}`)} className="inline-flex items-center px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700">
            <Plus className="h-5 w-5 mr-2" /> Create Product Description
          </button>
        </div>
      </div>
      {loading ? <div className="text-center py-12">Loading...</div> : products.length === 0 ? <div className="text-center py-12 text-gray-500 dark:text-gray-400">No product descriptions found</div> : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {products.map((product, index) => (
            <div key={product.id} onClick={() => navigate(`/simulator/practice-product-desc/${product.id}?projectId=${projectId}`)} className="bg-white dark:bg-gray-800 rounded-lg shadow p-6 cursor-pointer hover:shadow-lg">
              <h3 className="text-lg font-semibold text-gray-900 dark:text-white">{product.product_title}</h3>
              <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">{product.purpose?.substring(0, 100)}...</p>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
