import { ArrowUpRight, Coins, Landmark, Wallet } from 'lucide-react'
import { TokenIcon } from '@/components/Brand'
import type { AccountData, MarketData } from '@/hooks/useMeridian'
import { fmt, fmtRate } from '@/lib/format'
import { TOKENS, WAD, positionOf, type MarketAction, type Token } from '@/lib/meridian'

interface Props {
  market?: MarketData
  account?: AccountData
  isConnected: boolean
  onManage: (token: Token, action: MarketAction) => void
}

const COLS = 'lg:grid-cols-[minmax(170px,1.5fr)_minmax(90px,1fr)_minmax(90px,1fr)_minmax(110px,1.3fr)_minmax(110px,1.3fr)_minmax(120px,1.2fr)_196px]'

function Cell({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="cap mb-1 lg:hidden">{label}</div>
      <div className="num truncate text-[15px] font-semibold">{children}</div>
    </div>
  )
}

const STEPS = [
  { icon: Wallet, label: 'Get test tokens', href: 'https://faucet.circle.com' },
  { icon: Landmark, label: 'Supply one asset' },
  { icon: Coins, label: 'Add collateral, borrow' },
]

function Skel({ w }: { w: string }) {
  return <span className={`skeleton inline-block h-5 ${w}`} />
}

export function MarketsTable({ market, account, isConnected, onManage }: Props) {
  const empty = market ? market.usdc.supplyAssets + market.eurc.supplyAssets === 0n : false

  return (
    <section className="panel overflow-hidden" aria-label="Markets">
      <div
        className={`cap hidden items-center gap-5 border-b px-6 py-4 lg:grid ${COLS}`}
        style={{ borderColor: 'var(--line)', whiteSpace: 'nowrap' }}
      >
        <span>Asset</span>
        <span>Supply APR</span>
        <span>Borrow APR</span>
        <span>Total supplied</span>
        <span>Total borrowed</span>
        <span>Utilization</span>
        <span />
      </div>

      {TOKENS.map((token, i) => {
        const snap = market ? (token.symbol === 'USDC' ? market.usdc : market.eurc) : undefined
        const util = snap ? Number((snap.utilization * 1000n) / WAD) / 10 : 0
        const pos = account ? positionOf(account.position, token.symbol) : undefined
        const wallet = account ? account.balances[token.symbol] : undefined
        return (
          <div key={token.symbol} style={{ borderTop: i === 0 ? undefined : '1px solid var(--line)' }}>
            <div className={`grid grid-cols-2 items-center gap-x-5 gap-y-4 px-5 py-5 transition-colors hover:bg-[var(--hover-row)] sm:px-6 sm:py-6 ${COLS}`}>
              <div className="col-span-2 flex items-center gap-3.5 lg:col-span-1">
                <TokenIcon symbol={token.symbol} size={44} />
                <div className="min-w-0 flex-1">
                  <div className="display text-lg font-bold leading-tight">{token.symbol}</div>
                  <div className="truncate text-sm" style={{ color: 'var(--subtle)' }}>
                    {token.name}
                  </div>
                </div>
                {snap && (
                  <div className="flex flex-col items-end gap-1 lg:hidden">
                    <span className="pill pill-green">Earn {fmtRate(snap.supplyApr)}</span>
                    <span className="pill pill-ink">Borrow {fmtRate(snap.borrowApr)}</span>
                  </div>
                )}
              </div>

              <div className="hidden lg:block">
                <Cell label="Supply APR">
                {snap ? <span className="pill pill-green !text-[13px]">{fmtRate(snap.supplyApr)}</span> : <Skel w="w-16" />}
              </Cell>
              </div>
              <div className="hidden lg:block">
                <Cell label="Borrow APR">
                  {snap ? <span className="pill pill-ink !text-[13px]">{fmtRate(snap.borrowApr)}</span> : <Skel w="w-16" />}
                </Cell>
              </div>
              <Cell label="Total supplied">{snap ? fmt(snap.supplyAssets, token.decimals) : <Skel w="w-20" />}</Cell>
              <Cell label="Total borrowed">{snap ? fmt(snap.borrowAssets, token.decimals) : <Skel w="w-20" />}</Cell>

              <div className="col-span-2 lg:col-span-1">
                <div className="cap mb-1 lg:hidden">Utilization</div>
                <div className="flex items-center gap-2.5">
                  <div className="h-2 flex-1 overflow-hidden rounded-full" style={{ background: 'var(--track)' }}>
                    <div
                      className="h-full rounded-full transition-[width] duration-700"
                      style={{
                        width: `${Math.max(Math.min(util, 100), util > 0 ? 3 : 0)}%`,
                        background: util > 80 ? 'var(--danger)' : 'var(--ink)',
                      }}
                    />
                  </div>
                  <span className="num w-12 text-right text-[13px] font-semibold" style={{ color: 'var(--muted)' }}>
                    {util.toFixed(1)}%
                  </span>
                </div>
              </div>

              <div className="col-span-2 grid grid-cols-2 gap-2 lg:col-span-1">
                <button className="btn btn-primary" onClick={() => onManage(token, 'supply')}>
                  Supply
                </button>
                <button className="btn btn-soft" onClick={() => onManage(token, 'borrow')}>
                  Borrow
                </button>
              </div>
            </div>

            {isConnected && pos && wallet !== undefined && (
              <dl
                className="num grid grid-cols-2 gap-x-6 gap-y-2 px-5 py-3 text-sm sm:flex sm:flex-wrap sm:px-6"
                style={{ background: 'var(--panel-2)', borderTop: '1px solid var(--line)' }}
              >
                {[
                  ['In wallet', wallet],
                  ['Supplied', pos.suppliedAssets],
                  ['Collateral', pos.collateral],
                  ['Debt', pos.debt],
                ].map(([label, value]) => (
                  <div key={label as string} className="flex items-baseline gap-2 sm:mr-6">
                    <dt className="text-xs" style={{ color: 'var(--subtle)' }}>
                      {label as string}
                    </dt>
                    <dd className="font-semibold">
                      {fmt(value as bigint, token.decimals)} <span style={{ color: 'var(--subtle)' }}>{token.symbol}</span>
                    </dd>
                  </div>
                ))}
              </dl>
            )}
          </div>
        )
      })}

      {empty && (
        <ol className="grid gap-px border-t sm:grid-cols-3" style={{ borderColor: 'var(--line)', background: 'var(--line)' }} aria-label="Get started">
          {STEPS.map(({ icon: Icon, label, href }, i) => {
            const inner = (
              <>
                <span
                  className="display flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-bold"
                  style={{ background: 'var(--ink)', color: 'var(--on-ink)' }}
                >
                  {i + 1}
                </span>
                <Icon className="size-4 shrink-0" style={{ color: 'var(--subtle)' }} />
                <span className="truncate text-sm font-semibold">{label}</span>
                {href && <ArrowUpRight className="ml-auto size-4 shrink-0" style={{ color: 'var(--link)' }} />}
              </>
            )
            return (
              <li key={label} className="bg-[var(--panel-2)]">
                {href ? (
                  <a href={href} target="_blank" rel="noopener noreferrer" className="flex min-h-14 items-center gap-2.5 px-6 hover:bg-[var(--raised)]">
                    {inner}
                  </a>
                ) : (
                  <div className="flex min-h-14 items-center gap-2.5 px-6">{inner}</div>
                )}
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}
