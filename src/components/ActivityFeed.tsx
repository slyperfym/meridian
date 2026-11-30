import { Activity, ExternalLink } from 'lucide-react'
import { useAccount } from 'wagmi'
import { TokenIcon } from '@/components/Brand'
import { useActivity, type ActivityKind } from '@/hooks/useActivity'
import { fmt, shortAddress } from '@/lib/format'
import { CHAIN_ID, EURC, USDC } from '@/lib/meridian'
import { buildTxExplorerUrl } from '@/onchain-facts'

const LABEL: Record<ActivityKind, string> = {
  Supplied: 'Supplied',
  Withdrawn: 'Withdrew',
  CollateralDeposited: 'Added collateral',
  CollateralWithdrawn: 'Removed collateral',
  Borrowed: 'Borrowed',
  Repaid: 'Repaid',
  Liquidated: 'Liquidated',
}

export function ActivityFeed({ onSupply }: { onSupply?: () => void }) {
  const { address } = useAccount()
  const { data, isLoading, isError } = useActivity()

  return (
    <section className="panel p-5" aria-label="Recent activity">
      <div className="mb-1 flex items-baseline justify-between gap-3">
        <h2 className="display text-lg font-bold">Activity</h2>
        {data && (
          <span className="num text-[11px]" style={{ color: 'var(--subtle)' }}>
            Blocks {data.scannedFrom.toString()}–{data.head.toString()}
          </span>
        )}
      </div>

      {isLoading && (
        <div className="mt-3 flex flex-col gap-2" aria-label="Loading activity">
          <div className="skeleton h-9" />
          <div className="skeleton h-9" />
          <div className="skeleton h-9" />
        </div>
      )}
      {isError && (
        <p className="mt-2 text-sm font-medium" style={{ color: 'var(--danger)' }} role="alert">
          Could not load activity.
        </p>
      )}
      {data && data.items.length === 0 && (
        <div className="flex flex-col items-center justify-center gap-2 py-10" style={{ color: 'var(--subtle)' }}>
          <Activity className="size-6" />
          <span className="text-sm font-medium">No activity yet</span>
          {onSupply && (
            <button onClick={onSupply} className="btn btn-soft btn-sm mt-2">
              Make the first supply
            </button>
          )}
        </div>
      )}

      <ul className="divide-y" style={{ borderColor: 'var(--line)' }}>
        {data?.items.map((item) => {
          const token = item.asset.toLowerCase() === EURC.address.toLowerCase() ? EURC : USDC
          const mine = address && item.user.toLowerCase() === address.toLowerCase()
          return (
            <li key={item.id} className="flex items-center gap-3 py-2.5 text-sm" style={{ borderColor: 'var(--line)' }}>
              <TokenIcon symbol={token.symbol} size={22} />
              <span className="w-[130px] shrink-0 truncate font-semibold">{LABEL[item.kind]}</span>
              <span className="num min-w-0 flex-1 truncate">
                {fmt(item.amount, token.decimals)} {token.symbol}
              </span>
              <span
                className="mono hidden text-xs sm:inline"
                style={{ color: mine ? 'var(--link)' : 'var(--subtle)', fontWeight: mine ? 600 : 400 }}
              >
                {mine ? 'You' : shortAddress(item.user)}
              </span>
              <a
                href={buildTxExplorerUrl(CHAIN_ID, item.txHash)}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="View transaction"
                className="flex size-8 shrink-0 items-center justify-center rounded-full"
                style={{ color: 'var(--link)' }}
              >
                <ExternalLink className="size-3.5" />
              </a>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
