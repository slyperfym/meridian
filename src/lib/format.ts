import { formatUnitsFixed, parseUnitsExact } from '@/onchain-money'
import { MAX_UINT256, WAD } from '@/lib/meridian'

const withCommas = (value: string) => {
  const [whole, frac] = value.split('.')
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return frac === undefined ? grouped : `${grouped}.${frac}`
}

/** Format a raw 6-decimal token amount with thousands separators. */
export function fmt(raw: bigint, decimals: number, fractionDigits = 2): string {
  return withCommas(formatUnitsFixed(raw, decimals, fractionDigits))
}

/** Raw amount as an editable decimal string (no grouping, trimmed zeros). */
export function toInput(raw: bigint, decimals: number): string {
  const s = formatUnitsFixed(raw, decimals, decimals)
  return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s
}

export function parseInput(value: string, decimals: number): bigint | null {
  if (!value || value === '.') return null
  try {
    return parseUnitsExact(value, decimals)
  } catch {
    return null
  }
}

/** A 1e18-scaled rate as a percentage string. */
export function fmtRate(wad: bigint): string {
  return `${(Number((wad * 10000n) / WAD) / 100).toFixed(2)}%`
}

export function fmtHealth(hf: bigint): string {
  if (hf >= MAX_UINT256 / 2n) return 'No debt'
  return (Number((hf * 100n) / WAD) / 100).toFixed(2)
}

export function fmtHealthNumber(hf: number): string {
  if (!Number.isFinite(hf)) return 'No debt'
  return hf.toFixed(2)
}

export function shortAddress(address: string): string {
  return `${address.slice(0, 6)}...${address.slice(-4)}`
}

export function parseOnchainError(error: unknown): string {
  const e = error as { code?: number; message?: string; shortMessage?: string } | null
  const message = `${e?.shortMessage ?? ''} ${e?.message ?? ''}`.toLowerCase()
  if (e?.code === 4001 || message.includes('user rejected') || message.includes('user denied')) {
    return 'Transaction cancelled.'
  }
  if (message.includes('insufficient funds')) return 'Not enough gas. Get test USDC from the sidebar faucet.'
  if (message.includes('unhealthyposition')) return 'This would leave your position too close to liquidation.'
  if (message.includes('insufficientliquidity')) return 'Not enough liquidity in the pool for this amount.'
  if (message.includes('enough collateral') || message.includes('exceedsborrow')) {
    return 'Not enough collateral for this borrow.'
  }
  if (message.includes('paused')) return 'The market is paused right now.'
  if (message.includes('reverted')) return 'The transaction was rejected by the contract.'
  if (message.includes('network') || message.includes('timeout') || message.includes('http request failed')) {
    return 'Network issue. Check your connection and try again.'
  }
  return e?.shortMessage ?? 'Something went wrong. Please try again.'
}
