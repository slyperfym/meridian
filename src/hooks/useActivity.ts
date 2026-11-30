import { useQuery } from '@tanstack/react-query'
import type { Address, Hash } from 'viem'
import { usePublicClient } from 'wagmi'
import { CHAIN_ID, DEPLOY_BLOCK, MARKET_ADDRESS, marketEvents } from '@/lib/meridian'

/** Measured on the Arc Testnet RPC: 2,000-block ranges succeed, 10,000-block ranges are rejected. */
const CHUNK = 2000n
const MAX_CHUNKS = 10
const WANTED = 20

export type ActivityKind =
  | 'Supplied'
  | 'Withdrawn'
  | 'CollateralDeposited'
  | 'CollateralWithdrawn'
  | 'Borrowed'
  | 'Repaid'
  | 'Liquidated'

export interface ActivityItem {
  id: string
  kind: ActivityKind
  user: Address
  asset: Address
  amount: bigint
  txHash: Hash
  blockNumber: bigint
}

export interface ActivityResult {
  items: ActivityItem[]
  head: bigint
  scannedFrom: bigint
  /** True when the scan stopped before reaching the deployment block. */
  partial: boolean
}

export function useActivity() {
  const client = usePublicClient({ chainId: CHAIN_ID })

  return useQuery<ActivityResult>({
    queryKey: ['meridian-activity', MARKET_ADDRESS],
    enabled: Boolean(client && MARKET_ADDRESS),
    refetchInterval: 15_000,
    queryFn: async () => {
      if (!client || !MARKET_ADDRESS) throw new Error('Not ready')
      const head = await client.getBlockNumber()
      const floor = DEPLOY_BLOCK
      const items: ActivityItem[] = []
      let to = head
      let from = head
      let chunks = 0

      while (to >= floor && chunks < MAX_CHUNKS && items.length < WANTED) {
        from = to - CHUNK + 1n > floor ? to - CHUNK + 1n : floor
        const logs = await client.getLogs({
          address: MARKET_ADDRESS,
          events: marketEvents,
          fromBlock: from,
          toBlock: to,
        })
        for (const log of logs) {
          const a = log.args as Record<string, unknown>
          const kind = log.eventName
          const user = (kind === 'Repaid' ? a.borrower : kind === 'Liquidated' ? a.borrower : a.user) as Address
          const asset = (kind === 'Liquidated' ? a.debtAsset : a.asset) as Address
          const amount = (kind === 'Liquidated' ? a.repaid : a.amount) as bigint
          items.push({
            id: `${log.transactionHash}-${log.logIndex}`,
            kind,
            user,
            asset,
            amount,
            txHash: log.transactionHash,
            blockNumber: log.blockNumber,
          })
        }
        chunks++
        if (from === floor) break
        to = from - 1n
      }

      items.sort((p, q) => (q.blockNumber === p.blockNumber ? 0 : q.blockNumber > p.blockNumber ? 1 : -1))
      return { items: items.slice(0, WANTED), head, scannedFrom: from, partial: from > floor }
    },
  })
}
