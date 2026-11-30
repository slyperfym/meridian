import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { MarketData } from '@/hooks/useMeridian'
import { KINK, TOKENS, WAD, borrowRateAt, supplyRateAt, type Symbol } from '@/lib/meridian'

const PAD = { l: 38, r: 18, t: 12, b: 26 }
const Y_MAX = 0.7

function makeScale(W: number, H: number) {
  const innerW = W - PAD.l - PAD.r
  const x = (u: number) => PAD.l + u * innerW
  const y = (rate: number) => PAD.t + (1 - Math.min(rate, Y_MAX) / Y_MAX) * (H - PAD.t - PAD.b)
  const line = (fn: (u: number) => number) => {
    const pts: string[] = []
    for (let i = 0; i <= 100; i++) {
      const u = i / 100
      pts.push(`${i === 0 ? 'M' : 'L'}${x(u).toFixed(1)} ${y(fn(u)).toFixed(1)}`)
    }
    return pts.join(' ')
  }
  return { innerW, x, y, line }
}

const pct = (n: number) => `${(n * 100).toFixed(2)}%`

function Readout({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div>
      <div className="cap">{label}</div>
      <div className="display num mt-0.5 text-xl font-bold" style={{ color }}>
        {value}
      </div>
    </div>
  )
}

export function RateCurve({ market }: { market?: MarketData }) {
  const [symbol, setSymbol] = useState<Symbol>('USDC')
  const [hover, setHover] = useState<number | null>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const [W, setW] = useState(560)
  const gid = useId()

  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const ro = new ResizeObserver(([entry]) => setW(Math.max(260, Math.round(entry.contentRect.width))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const H = W < 420 ? 190 : 230
  const { innerW, x, y, line } = useMemo(() => makeScale(W, H), [W, H])

  const snap = market ? (symbol === 'USDC' ? market.usdc : market.eurc) : undefined
  const util = snap ? Number((snap.utilization * 10000n) / WAD) / 10000 : 0
  const u = hover ?? util

  const borrowLine = useMemo(() => line(borrowRateAt), [line])
  const supplyLine = useMemo(() => line(supplyRateAt), [line])
  const supplyArea = `${supplyLine} L${x(1)} ${y(0)} L${x(0)} ${y(0)} Z`
  const borrowArea = `${borrowLine} L${x(1)} ${y(0)} L${x(0)} ${y(0)} Z`

  const scrub = (clientX: number) => {
    const rect = svgRef.current?.getBoundingClientRect()
    if (!rect) return
    const px = ((clientX - rect.left) / rect.width) * W
    setHover(Math.max(0, Math.min(1, (px - PAD.l) / innerW)))
  }

  return (
    <section className="panel p-5" aria-label="Interest rates">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="display text-lg font-bold">Rates</h2>
        <div className="flex gap-1" role="tablist" aria-label="Asset">
          {TOKENS.map((t) => (
            <button
              key={t.symbol}
              role="tab"
              aria-selected={t.symbol === symbol}
              onClick={() => setSymbol(t.symbol)}
              className="chip"
              style={t.symbol === symbol ? { background: 'var(--ink)', color: 'var(--on-ink)' } : undefined}
            >
              {t.symbol}
            </button>
          ))}
        </div>
      </div>

      <div className="mb-2 grid grid-cols-3 gap-3">
        <Readout label={hover === null ? 'Utilization' : 'If utilization'} value={`${(u * 100).toFixed(1)}%`} />
        <Readout label="Borrow APR" value={pct(borrowRateAt(u))} />
        <Readout label="Supply APR" value={pct(supplyRateAt(u))} color="var(--success)" />
      </div>

      <div ref={wrapRef}>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        className="w-full cursor-crosshair touch-none"
        role="img"
        aria-label="Borrow and supply APR by utilization"
        onPointerMove={(e) => scrub(e.clientX)}
        onPointerDown={(e) => scrub(e.clientX)}
        onPointerLeave={() => setHover(null)}
      >
        <defs>
          <linearGradient id={`${gid}-s`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="var(--success)" stopOpacity="0.28" />
            <stop offset="100%" stopColor="var(--success)" stopOpacity="0" />
          </linearGradient>
          <linearGradient id={`${gid}-b`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="var(--ink)" stopOpacity="0.12" />
            <stop offset="100%" stopColor="var(--ink)" stopOpacity="0" />
          </linearGradient>
        </defs>

        {[0, 0.2, 0.4, 0.6].map((r) => (
          <g key={r}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(r)} y2={y(r)} stroke="var(--line)" strokeWidth="1" />
            <text x={PAD.l - 6} y={y(r) + 4} textAnchor="end" fontSize="12" fill="var(--subtle)">
              {Math.round(r * 100)}%
            </text>
          </g>
        ))}
        {[0, 0.5, KINK, 1].map((k) => (
          <text key={k} x={x(k)} y={H - 8} textAnchor="middle" fontSize="12" fill="var(--subtle)">
            {Math.round(k * 100)}%
          </text>
        ))}
        <line x1={x(KINK)} x2={x(KINK)} y1={PAD.t} y2={H - PAD.b} stroke="var(--line-strong)" strokeDasharray="3 3" />

        <path d={borrowArea} fill={`url(#${gid}-b)`} />
        <path d={supplyArea} fill={`url(#${gid}-s)`} />
        <path d={borrowLine} fill="none" stroke="var(--ink)" strokeWidth="2.5" strokeLinecap="round" />
        <path d={supplyLine} fill="none" stroke="var(--success)" strokeWidth="2.5" strokeLinecap="round" />

        {snap && hover !== null && (
          <line x1={x(util)} x2={x(util)} y1={PAD.t} y2={H - PAD.b} stroke="var(--subtle)" strokeDasharray="2 3" opacity="0.7" />
        )}
        <line x1={x(u)} x2={x(u)} y1={PAD.t} y2={H - PAD.b} stroke="var(--ink)" strokeOpacity="0.35" />
        <circle cx={x(u)} cy={y(borrowRateAt(u))} r="5.5" fill="var(--ink)" stroke="var(--panel)" strokeWidth="2.5" />
        <circle cx={x(u)} cy={y(supplyRateAt(u))} r="5.5" fill="var(--success)" stroke="var(--panel)" strokeWidth="2.5" />
      </svg>
      </div>
    </section>
  )
}
