import type { AccountData, MarketData } from '@/hooks/useMeridian'
import { MAX_UINT256, WAD, toValue } from '@/lib/meridian'

const asNumber = (wad: bigint) => Number(wad) / Number(WAD)

/** Yearly earnings minus interest cost, as a share of net equity. Null with no equity. */
export function netApy(account: AccountData, market: MarketData): number | null {
  const { usdc, eurc } = account.position
  const price = market.eurcPrice
  const earn =
    Number(usdc.suppliedAssets) * asNumber(market.usdc.supplyApr) +
    Number(toValue('EURC', eurc.suppliedAssets, price)) * asNumber(market.eurc.supplyApr)
  const cost =
    Number(usdc.debt) * asNumber(market.usdc.borrowApr) +
    Number(toValue('EURC', eurc.debt, price)) * asNumber(market.eurc.borrowApr)
  const equity =
    Number(usdc.suppliedAssets + usdc.collateral - usdc.debt) +
    Number(toValue('EURC', eurc.suppliedAssets + eurc.collateral, price)) -
    Number(toValue('EURC', eurc.debt, price))
  if (equity <= 0) return null
  return (earn - cost) / equity
}

/** Share of collateral value that can be lost before liquidation. Null with no debt. */
export function liquidationBuffer(healthFactor: bigint): number | null {
  if (healthFactor >= MAX_UINT256 / 2n) return null
  const hf = asNumber(healthFactor)
  return hf > 1 ? 1 - 1 / hf : 0
}

export function hasPosition(account: AccountData): boolean {
  const { usdc, eurc } = account.position
  return [usdc, eurc].some((p) => p.suppliedAssets > 0n || p.collateral > 0n || p.debt > 0n)
}
