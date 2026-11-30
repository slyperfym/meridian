import { ConnectKitButton } from 'connectkit'
import type { AccountData, MarketData } from '@/hooks/useMeridian'
import { liquidationBuffer, netApy } from '@/lib/account'
import { fmt, fmtHealth } from '@/lib/format'
import { LIQUIDATION_THRESHOLD, LTV, MAX_UINT256, USDC } from '@/lib/meridian'

function tone(hf: bigint) {
  if (hf >= MAX_UINT256 / 2n) return 'var(--success)'
  const n = Number(hf) / 1e18
  return n >= 1.5 ? 'var(--success)' : n >= 1.15 ? 'var(--warn)' : 'var(--danger)'
}

function Gauge({ hf, compact = false }: { hf: bigint; compact?: boolean }) {
  const noDebt = hf >= MAX_UINT256 / 2n
  const n = noDebt ? Infinity : Number(hf) / 1e18
  const f = noDebt ? 1 : Math.max(0, Math.min(1, (n - 1) / 1.5))
  const theta = Math.PI - f * Math.PI
  const ex = 90 + 72 * Math.cos(theta)
  const ey = 90 - 72 * Math.sin(theta)
  return (
    <div className={`relative mx-auto ${compact ? "w-full" : "w-[168px]"}`}>
      <svg viewBox="0 0 180 100" className="w-full" aria-hidden="true">
        <path d="M18 90 A72 72 0 0 1 162 90" fill="none" stroke="var(--track)" strokeWidth="12" strokeLinecap="round" />
        {f > 0 && (
          <path
            d={`M18 90 A72 72 0 0 1 ${ex.toFixed(2)} ${ey.toFixed(2)}`}
            fill="none"
            stroke={tone(hf)}
            strokeWidth="12"
            strokeLinecap="round"
          />
        )}
      </svg>
      <div className="absolute inset-x-0 bottom-0 text-center">
        <div className={`display num font-bold leading-none ${compact ? 'text-lg' : 'text-2xl'}`} style={{ color: tone(hf) }}>
          {noDebt ? '∞' : fmtHealth(hf)}
        </div>
        {!compact && <div className="cap mt-1">Health</div>}
      </div>
    </div>
  )
}

function Stat({ label, value, sub, color, row }: { label: string; value: string; sub?: string; color?: string; row?: boolean }) {
  return (
    <div className={`min-w-0 ${row ? 'col-span-2 flex items-baseline justify-between gap-3 sm:col-span-1 sm:block' : ''}`}>
      <div className="cap">{label}</div>
      <div className="display num mt-1 truncate text-xl font-bold sm:text-2xl" style={{ color }}>
        {value}
      </div>
      {sub && (
        <div className={`num mt-0.5 truncate text-xs ${row ? 'hidden sm:block' : ''}`} style={{ color: 'var(--subtle)' }}>
          {sub}
        </div>
      )}
    </div>
  )
}

function LtvBar({ collateral, debt }: { collateral: bigint; debt: bigint }) {
  const ltv = collateral > 0n ? Number(debt) / Number(collateral) : 0
  const danger = ltv >= LTV
  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between">
        <span className="cap">Loan to value</span>
        <span className="num text-sm font-bold" style={{ color: danger ? 'var(--danger)' : 'var(--ink)' }}>
          {(ltv * 100).toFixed(1)}%
        </span>
      </div>
      <div className="relative mt-3 h-2 rounded-full" style={{ background: 'var(--track)' }}>
        <div
          className="h-full rounded-full transition-[width] duration-500"
          style={{ width: `${Math.min(ltv, 1) * 100}%`, background: danger ? 'var(--danger)' : 'var(--ink)' }}
        />
        {[LTV, LIQUIDATION_THRESHOLD].map((t) => (
          <span
            key={t}
            className="absolute -top-1 h-4 w-0.5 rounded-full"
            style={{ left: `${t * 100}%`, background: t === LTV ? 'var(--warn)' : 'var(--danger)' }}
          />
        ))}
      </div>
      <div className="num relative mt-1.5 h-3 text-[10px] font-semibold" style={{ color: 'var(--subtle)' }}>
        <span className="absolute" style={{ left: `${LTV * 100}%`, transform: 'translateX(-70%)' }}>
          Limit {LTV * 100}%
        </span>
        <span className="absolute right-0" style={{ color: 'var(--danger)' }}>
          {LIQUIDATION_THRESHOLD * 100}%
        </span>
      </div>
    </div>
  )
}

interface Props {
  account?: AccountData
  market?: MarketData
  isConnected: boolean
}

export function PositionStrip({ account, market, isConnected }: Props) {
  const p = account?.position
  const apy = account && market ? netApy(account, market) : null
  const buffer = p ? liquidationBuffer(p.healthFactor) : null

  if (!isConnected) {
    return (
      <section className="panel flex flex-col items-center gap-4 p-5 text-center sm:flex-row sm:p-6 sm:text-left" aria-label="Your position">
        <div className="w-[120px] shrink-0 opacity-50">
          <Gauge hf={MAX_UINT256} compact />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="display text-lg font-bold">Your position</h2>
          <p className="text-sm" style={{ color: 'var(--muted)' }}>
            Health, collateral, debt and net APY.
          </p>
        </div>
        <ConnectKitButton.Custom>
          {({ show }) => (
            <button onClick={show} className="btn btn-primary w-full sm:w-auto">
              Connect wallet
            </button>
          )}
        </ConnectKitButton.Custom>
      </section>
    )
  }

  return (
    <section className="panel relative p-5 sm:p-6" aria-label="Your position">
      <div
        className="grid grid-cols-2 items-center gap-x-6 gap-y-5 lg:grid-cols-[168px_1fr_1fr_1.5fr_1fr] lg:gap-x-8"
>
        <div className="col-span-2 lg:col-span-1">
          <Gauge hf={p ? p.healthFactor : MAX_UINT256} />
        </div>
        <Stat
          label="Collateral"
          value={p ? fmt(p.totalCollateralValue, USDC.decimals) : '—'}
          sub={buffer !== null ? `${(buffer * 100).toFixed(0)}% buffer to liquidation` : 'USDC value'}
        />
        <Stat label="Debt" value={p ? fmt(p.totalDebtValue, USDC.decimals) : '—'} sub={p ? `Can borrow ${fmt(p.borrowCapacityValue, USDC.decimals)}` : 'USDC value'} />
        <div className="col-span-2 lg:col-span-1">
          <LtvBar collateral={p?.totalCollateralValue ?? 0n} debt={p?.totalDebtValue ?? 0n} />
        </div>
        <Stat
          label="Net APY"
          value={apy === null ? '—' : `${(apy * 100).toFixed(2)}%`}
          color={apy === null ? undefined : apy >= 0 ? 'var(--success)' : 'var(--danger)'}
          sub="On your equity"
          row
        />
      </div>

    </section>
  )
}
