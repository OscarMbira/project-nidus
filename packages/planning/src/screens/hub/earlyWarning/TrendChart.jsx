/**
 * v1365 — small trend line for one signal (last weeks of daily measurements). Plain SVG, light and dark.
 * Each point is coloured by that day's result; days without a number (not measured) are gaps.
 *
 * @param {{ points: Array<{ date: string, value: number|null, result: string }>, label: string, formatValue?: (v:number)=>string }} props
 */
const DOT = {
  at_risk: 'fill-red-500 dark:fill-red-400',
  watch: 'fill-amber-500 dark:fill-amber-400',
  on_track: 'fill-green-600 dark:fill-green-400',
}

export default function TrendChart({ points = [], label, formatValue = (v) => String(v) }) {
  const measured = points.filter((p) => p.value !== null && p.value !== undefined && !Number.isNaN(p.value))
  if (measured.length < 2) {
    return <p className="text-xs text-gray-500 dark:text-gray-400">The trend appears after two or more daily checks.</p>
  }
  const W = 240
  const H = 48
  const pad = 4
  const values = measured.map((p) => p.value)
  const min = Math.min(...values)
  const max = Math.max(...values)
  const span = max - min || 1
  const x = (i) => pad + (i * (W - pad * 2)) / Math.max(points.length - 1, 1)
  const y = (v) => H - pad - ((v - min) * (H - pad * 2)) / span
  const segments = []
  let current = []
  points.forEach((p, i) => {
    if (p.value === null || p.value === undefined || Number.isNaN(p.value)) {
      if (current.length) segments.push(current)
      current = []
    } else {
      current.push(`${x(i).toFixed(1)},${y(p.value).toFixed(1)}`)
    }
  })
  if (current.length) segments.push(current)
  const first = measured[0]
  const last = measured[measured.length - 1]

  return (
    <figure className="m-0">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full max-w-xs h-12"
        role="img"
        aria-label={`${label}: from ${formatValue(first.value)} on ${first.date} to ${formatValue(last.value)} on ${last.date}`}
      >
        {segments.map((s, i) => (
          <polyline key={i} points={s.join(' ')} fill="none" className="stroke-blue-500 dark:stroke-blue-400" strokeWidth="1.5" />
        ))}
        {points.map((p, i) => (p.value === null || p.value === undefined ? null : (
          <circle key={p.date} cx={x(i)} cy={y(p.value)} r="2" className={DOT[p.result] || 'fill-gray-400'}>
            <title>{`${p.date}: ${formatValue(p.value)}`}</title>
          </circle>
        )))}
      </svg>
      <figcaption className="text-xs text-gray-500 dark:text-gray-400">
        {formatValue(min)} – {formatValue(max)} over {points.length} day(s)
      </figcaption>
    </figure>
  )
}
