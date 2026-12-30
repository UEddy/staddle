import { useEffect, useId, useMemo, useState } from 'react'

const W = 1200
const H = 560
const FLOOR = 250 // the underside of the barn never moves
const STEP = 11 // pixels a day
const LEGS = [-150, -52, 52, 150]

/** The ground is the price of ZEC, the barn is what the money is worth, and the stones
 *  under it are the dollars, exactly as long as they have to be. */
export function Barn({ prices, day, label, sub, centred, tilt = 0 }: { prices: number[]; day: number; label: string; sub?: string; centred?: boolean; /** degrees, when only part is held */ tilt?: number }) {
  const id = useId()
  // Beside the words on a wide screen, in the middle on a narrow one.
  const [wide, setWide] = useState(() => matchMedia('(min-width: 60rem)').matches)
  useEffect(() => {
    const q = matchMedia('(min-width: 60rem)')
    const go = () => setWide(q.matches)
    q.addEventListener('change', go)
    return () => q.removeEventListener('change', go)
  }, [])
  const X = wide && !centred ? 790 : W / 2
  const { line, height } = useMemo(() => {
    const lo = Math.log(Math.min(...prices)), hi = Math.log(Math.max(...prices))
    const smooth = prices.map((_, i) => {
      const w = prices.slice(Math.max(0, i - 2), i + 3)
      return w.reduce((a, b) => a + Math.log(b), 0) / w.length
    })
    const y = (v: number) => 520 - ((v - lo) / (hi - lo)) * 210
    const height = (d: number) => {
      const c = Math.min(Math.max(d, 0), smooth.length - 1)
      const i = Math.floor(c)
      return y(smooth[i] + ((smooth[i + 1] ?? smooth[i]) - smooth[i]) * (c - i))
    }
    const line = smooth.map((v, i) => `${i ? 'L' : ''}${i * STEP} ${y(v).toFixed(1)}`).join('')
    return { line: `M-2000 ${y(smooth[0]).toFixed(1)}L${line}L${(smooth.length - 1) * STEP + 2000} ${y(smooth[smooth.length - 1]).toFixed(1)}`, height }
  }, [prices])

  const shift = X - day * STEP
  return (
    <svg className="barn" viewBox={centred ? `-250 0 1700 ${H - 20}` : `0 0 ${W} ${H}`} role="img" aria-label={`A barn on stone legs, level above uneven ground. ${label}`} preserveAspectRatio={wide && !centred ? "xMidYMax meet" : "xMidYMax slice"}>
      <defs>
        <pattern id={`${id}b`} width="400" height="17" patternUnits="userSpaceOnUse" y="4">
          <path d="M0 16.2H400" stroke="#2f444f" strokeWidth="1.3" />
          <path d="M31 6h26M140 11h44M236 5h18M318 9h37" stroke="#22343d" strokeWidth="1.4" strokeLinecap="round" />
        </pattern>
        <pattern id={`${id}t`} width="22" height="15" patternUnits="userSpaceOnUse">
          <path d="M0 14.4Q5.5 9 11 14.4T22 14.4" fill="none" stroke="#74261a" strokeWidth="1.5" />
        </pattern>
        <pattern id={`${id}g`} width="46" height="30" patternUnits="userSpaceOnUse">
          <path d="M3 9l8-4M24 5l9-3M14 20l9-4M36 24l7-3" stroke="#2f3d1f" strokeWidth="1.7" strokeLinecap="round" />
        </pattern>
      </defs>

      {LEGS.map((dx) => {
        const foot = Math.max(height(day + dx / STEP) + 26, FLOOR + 30)
        const x = X + dx
        return (
          <g key={dx} stroke="#17252d" strokeWidth="4" strokeLinejoin="round">
            <path d={`M${x - 12} ${FLOOR + 20}L${x - 21} ${foot}H${x + 21}L${x + 12} ${FLOOR + 20}Z`} fill="#b3b9b1" />
            <path d={`M${x + 3} ${FLOOR + 26}L${x + 9} ${foot - 6}`} strokeWidth="2.4" fill="none" />
            <path d={`M${x - 37} ${FLOOR + 21}C${x - 35} ${FLOOR + 2} ${x - 17} ${FLOOR - 2} ${x} ${FLOOR - 2}S${x + 35} ${FLOOR + 2} ${x + 37} ${FLOOR + 21}Z`} fill="#c9cec6" />
          </g>
        )
      })}

      <g transform={`translate(${shift.toFixed(2)} 0)`}>
        <path d={`${line}V900H-2000Z`} fill="#5d6e35" />
        <path d={`${line}V900H-2000Z`} fill={`url(#${id}g)`} />
        <path d={line} fill="none" stroke="#17252d" strokeWidth="5" strokeLinejoin="round" />
        {[26, 58, 98].map((d, i) => (
          <path key={d} d={line} transform={`translate(0 ${d})`} fill="none" stroke="#17252d" strokeWidth={2.2 - i * 0.5} strokeDasharray={['90 14 40 10', '60 26', '34 40'][i]} />
        ))}
      </g>

      <g transform={`rotate(${tilt} ${X} ${FLOOR})`}>
        <g stroke="#17252d" strokeWidth="5" strokeLinejoin="round">
          <rect x={X - 206} y={FLOOR - 16} width="412" height="16" fill="#3a2a20" />
          <rect x={X - 196} y={FLOOR - 142} width="392" height="126" fill="#17252d" />
          <rect x={X - 196} y={FLOOR - 142} width="392" height="126" fill={`url(#${id}b)`} stroke="none" />
          <path d={`M${X - 222} ${FLOOR - 136}L${X - 150} ${FLOOR - 236}H${X + 150}L${X + 222} ${FLOOR - 136}Z`} fill="#a8432f" />
          <path d={`M${X - 222} ${FLOOR - 136}L${X - 150} ${FLOOR - 236}H${X + 150}L${X + 222} ${FLOOR - 136}Z`} fill={`url(#${id}t)`} stroke="none" />
        </g>
        <text className="barn-sum" x={X} y={FLOOR - (sub ? 64 : 48)} textAnchor="middle">{label}</text>
        {sub && <text className="barn-sub" x={X} y={FLOOR - 32} textAnchor="middle">{sub}</text>}
      </g>
    </svg>
  )
}
