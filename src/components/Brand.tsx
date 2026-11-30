import { TokenEURC, TokenUSDC } from '@web3icons/react'
import type { Symbol } from '@/lib/meridian'

export function BrandMark({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <circle cx="16" cy="16" r="13" stroke="currentColor" strokeWidth="2" />
      <ellipse cx="16" cy="16" rx="5.5" ry="13" stroke="currentColor" strokeWidth="1.5" opacity="0.6" />
      <path d="M3.5 16h25" stroke="currentColor" strokeWidth="1.5" opacity="0.6" />
      <circle cx="16" cy="16" r="2.5" fill="currentColor" />
    </svg>
  )
}

export function Brand() {
  return (
    <div className="flex items-center gap-2" style={{ color: 'var(--on-navy)' }}>
      <BrandMark />
      <span className="display text-xl font-bold">Meridian</span>
    </div>
  )
}

export function TokenIcon({ symbol, size = 32 }: { symbol: Symbol; size?: number }) {
  return symbol === 'USDC' ? (
    <TokenUSDC variant="branded" size={size} />
  ) : (
    <TokenEURC variant="branded" size={size} />
  )
}
