import { useMemo } from 'react'
import { erc20Abi, type Address } from 'viem'
import { useAccount, useReadContracts } from 'wagmi'
import {
  CHAIN_ID,
  EURC,
  MARKET_ADDRESS,
  USDC,
  marketAbi,
  type MarketSnapshot,
  type UserPosition,
} from '@/lib/meridian'

const POLL_MS = 10_000

export interface MarketData {
  usdc: MarketSnapshot
  eurc: MarketSnapshot
  eurcPrice: bigint
  paused: boolean
  owner: Address
  lastPriceUpdate: bigint
}

export function useMarketData() {
  const enabled = Boolean(MARKET_ADDRESS)
  const market = MARKET_ADDRESS as Address
  const { data, isLoading, refetch } = useReadContracts({
    contracts: [
      { address: market, abi: marketAbi, functionName: 'getMarket', args: [USDC.address], chainId: CHAIN_ID },
      { address: market, abi: marketAbi, functionName: 'getMarket', args: [EURC.address], chainId: CHAIN_ID },
      { address: market, abi: marketAbi, functionName: 'eurcPrice', chainId: CHAIN_ID },
      { address: market, abi: marketAbi, functionName: 'paused', chainId: CHAIN_ID },
      { address: market, abi: marketAbi, functionName: 'owner', chainId: CHAIN_ID },
      { address: market, abi: marketAbi, functionName: 'lastPriceUpdate', chainId: CHAIN_ID },
    ],
    allowFailure: false,
    query: { enabled, refetchInterval: POLL_MS },
  })

  const market_: MarketData | undefined = useMemo(() => {
    if (!data) return undefined
    const [u, e, price, paused, owner, lastPriceUpdate] = data
    const snap = (t: typeof u): MarketSnapshot => ({
      supplyAssets: t[0],
      borrowAssets: t[1],
      utilization: t[2],
      supplyApr: t[3],
      borrowApr: t[4],
      liquidity: t[5],
    })
    return { usdc: snap(u), eurc: snap(e), eurcPrice: price, paused, owner, lastPriceUpdate }
  }, [data])

  return { market: market_, isLoading: enabled && isLoading, refetch }
}

export interface AccountData {
  position: UserPosition
  balances: { USDC: bigint; EURC: bigint }
  allowances: { USDC: bigint; EURC: bigint }
  maxWithdrawable: { USDC: bigint; EURC: bigint }
}

export function useAccountData() {
  const { address } = useAccount()
  const enabled = Boolean(MARKET_ADDRESS && address)
  const market = MARKET_ADDRESS as Address
  const user = address as Address
  const { data, isLoading, refetch } = useReadContracts({
    contracts: [
      { address: market, abi: marketAbi, functionName: 'getUserPosition', args: [user], chainId: CHAIN_ID },
      { address: USDC.address, abi: erc20Abi, functionName: 'balanceOf', args: [user], chainId: CHAIN_ID },
      { address: EURC.address, abi: erc20Abi, functionName: 'balanceOf', args: [user], chainId: CHAIN_ID },
      { address: USDC.address, abi: erc20Abi, functionName: 'allowance', args: [user, market], chainId: CHAIN_ID },
      { address: EURC.address, abi: erc20Abi, functionName: 'allowance', args: [user, market], chainId: CHAIN_ID },
      { address: market, abi: marketAbi, functionName: 'maxWithdrawable', args: [user, USDC.address], chainId: CHAIN_ID },
      { address: market, abi: marketAbi, functionName: 'maxWithdrawable', args: [user, EURC.address], chainId: CHAIN_ID },
    ],
    allowFailure: false,
    query: { enabled, refetchInterval: POLL_MS },
  })

  const account: AccountData | undefined = useMemo(() => {
    if (!data) return undefined
    const [p, balU, balE, alU, alE, mwU, mwE] = data
    return {
      position: {
        usdc: p.usdcPosition,
        eurc: p.eurcPosition,
        totalCollateralValue: p.totalCollateralValue,
        totalDebtValue: p.totalDebtValue,
        borrowCapacityValue: p.borrowCapacityValue,
        healthFactor: p.healthFactor,
      },
      balances: { USDC: balU, EURC: balE },
      allowances: { USDC: alU, EURC: alE },
      maxWithdrawable: { USDC: mwU, EURC: mwE },
    }
  }, [data])

  return { account, isLoading: enabled && isLoading, refetch }
}
