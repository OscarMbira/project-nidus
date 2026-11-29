import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { listOPAs } from '../../../services/sim/simOPAService'
import { getCurrentUserAccountId } from '@nidus/shared/utils/accountResolution'

export default function SimOPAOnHold() {
  const navigate = useNavigate()
  const [rows, setRows] = useState([])
  useEffect(() => {
    ;(async () => {
      const id = await getCurrentUserAccountId()
      if (!id) return
      const { data } = await listOPAs(id, { onHoldOnly: true })
      setRows(data || [])
    })()
  }, [])
  return (
    <div className="max-w-3xl mx-auto px-4 py-8">
      <button type="button" onClick={() => navigate(-1)} className="text-gray-600 dark:text-gray-400 mb-4 inline-block">
        Back
      </button>
      <ul className="divide-y divide-gray-200 dark:divide-gray-700 border border-gray-200 dark:border-gray-700 rounded-lg">
        {rows.map((r) => (
          <li key={r.id} className="p-4">
            <button type="button" className="text-gray-900 dark:text-white" onClick={() => navigate(`/simulator/opa/${r.id}/edit`)}>
              {r.title}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
