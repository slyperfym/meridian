import { ArrowLeftRight } from 'lucide-react'
import { AnimatedAmount } from '@/components/AnimatedAmount'
import type { Tab } from '@/components/Header'
import type { MarketData } from '@/hooks/useMeridian'
import { fmtRate } from '@/lib/format'
import {
  EURC,
  LIQUIDATION_THRESHOLD,
  LTV,
  USDC,
  WAD,
  toValue,
  type MarketAction,
  type Token,
} from '@/lib/meridian'

interface Props {
  tab: Tab
  market?: MarketData
  onManage: (token: Token, action: MarketAction) => void
  onTab: (tab: Tab) => void
}

const TITLES: Record<Exclude<Tab, 'markets'>, string> = { swap: 'Swap', admin: 'Admin' }

function Tile({ label, children, sub }: { label: string; children: React.ReactNode; sub?: string }) {
  return (
    <div className="min-w-0 px-5 py-4">
      <div className="text-[11px] font-semibold uppercase tracking-[0.08em]" style={{ color: 'var(--on-navy-muted)' }}>
        {label}
      </div>
      <div className="display num mt-1 truncate text-2xl font-bold" style={{ color: 'var(--on-navy)' }}>
        {children}
      </div>
      {sub && (
        <div className="mt-0.5 text-xs" style={{ color: 'var(--on-navy-muted)' }}>
          {sub}
        </div>
      )}
    </div>
  )
}

const GHOST = {
  background: 'rgba(255,255,255,0.08)',
  border: '1px solid rgba(255,255,255,0.18)',
  color: 'var(--on-navy)',
}

export function Hero({ tab, market, onManage, onTab }: Props) {
  const price = market?.eurcPrice ?? 0n
  const supplied = market ? market.usdc.supplyAssets + toValue('EURC', market.eurc.supplyAssets, price) : undefined
  const borrowed = market ? market.usdc.borrowAssets + toValue('EURC', market.eurc.borrowAssets, price) : undefined
  const utilization = supplied && borrowed !== undefined && supplied > 0n ? (borrowed * WAD) / supplied : 0n
  const eurcPrice = market ? (Number((price * 10000n) / WAD) / 10000).toFixed(4) : '—'

  if (tab !== 'markets') {
    return (
      <div className="mx-auto flex w-full max-w-[1240px] items-end justify-between gap-6 px-4 pb-24 pt-9 sm:px-6 sm:pt-12">
        <h1 className="display text-5xl font-bold leading-none sm:text-6xl" style={{ color: 'var(--on-navy)' }}>
          {TITLES[tab]}
        </h1>
        <div className="text-right">
          <div className="text-[11px] font-semibold uppercase tracking-[0.08em]" style={{ color: 'var(--on-navy-muted)' }}>
            EURC price
          </div>
          <div className="display num mt-1 text-2xl font-bold" style={{ color: 'var(--on-navy)' }}>
            {eurcPrice}
            <span className="ml-1.5 text-xs font-semibold tracking-normal" style={{ fontFamily: "'DM Sans', sans-serif", color: 'var(--on-navy-muted)' }}>
              USDC
            </span>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="mx-auto grid w-full max-w-[1240px] items-end gap-8 px-4 pb-24 pt-9 sm:px-6 sm:pt-12 lg:grid-cols-[1fr_auto] lg:gap-14">
      <div className="min-w-0">
        <div className="text-[11px] font-semibold uppercase tracking-[0.1em]" style={{ color: 'var(--on-navy-muted)' }}>
          Total supplied
        </div>
        <div className="display num mt-2 flex items-baseline gap-3 leading-none" style={{ color: 'var(--on-navy)' }}>
          <span className="text-[44px] font-bold sm:text-7xl">
            <AnimatedAmount raw={supplied} decimals={USDC.decimals} />
          </span>
          <span className="text-base font-semibold tracking-normal sm:text-lg" style={{ color: 'var(--on-navy-muted)', fontFamily: "'DM Sans', sans-serif" }}>
            USDC
          </span>
        </div>

        <div className="mt-6 grid grid-cols-3 gap-2 sm:flex sm:flex-wrap">
          <button className="btn" style={{ background: 'var(--on-navy)', color: 'var(--navy)' }} onClick={() => onManage(USDC, 'supply')}>
            Supply
          </button>
          <button className="btn" style={GHOST} onClick={() => onManage(EURC, 'borrow')}>
            Borrow
          </button>
          <button className="btn" style={GHOST} onClick={() => onTab('swap')}>
            <ArrowLeftRight className="size-4" />
            Swap
          </button>
        </div>
      </div>

      <dl
        className="grid grid-cols-2 overflow-hidden rounded-2xl lg:w-[500px]"
        style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.12)' }}
      >
        {[
          <Tile key="b" label="Borrowed">
            <AnimatedAmount raw={borrowed} decimals={USDC.decimals} />
          </Tile>,
          <Tile key="u" label="Utilization">
            {market ? fmtRate(utilization) : '—'}
          </Tile>,
          <Tile key="p" label="EURC price" sub="in USDC">
            {eurcPrice}
          </Tile>,
          <Tile key="l" label="Max LTV" sub={`Liquidation at ${Math.round(LIQUIDATION_THRESHOLD * 100)}%`}>
            {Math.round(LTV * 100)}%
          </Tile>,
        ].map((tile, i) => (
          <div
            key={i}
            style={{
              borderTop: i > 1 ? '1px solid rgba(255,255,255,0.1)' : undefined,
              borderLeft: i % 2 === 1 ? '1px solid rgba(255,255,255,0.1)' : undefined,
            }}
          >
            {tile}
          </div>
        ))}
      </dl>
    </div>
  )
}
