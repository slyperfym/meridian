import { useEffect, useMemo, useState } from 'react'
import { ConnectKitButton } from 'connectkit'
import { motion } from 'framer-motion'
import { ArrowRight, CheckCircle2, ExternalLink, Loader2, X } from 'lucide-react'
import { toast } from 'sonner'
import { TokenIcon } from '@/components/Brand'
import type { AccountData, MarketData } from '@/hooks/useMeridian'
import { useMarketAction } from '@/hooks/useMarketAction'
import { fmt, fmtHealthNumber, fmtRate, parseInput, toInput } from '@/lib/format'
import {
  CHAIN_ID,
  MAX_UINT256,
  fromValue,
  positionOf,
  projectedHealth,
  toValue,
  type MarketAction,
  type Token,
} from '@/lib/meridian'
import { buildTxExplorerUrl } from '@/onchain-facts'

type TabId = 'supply' | 'withdraw' | 'borrow' | 'repay' | 'collateral'

const TABS: { id: TabId; label: string }[] = [
  { id: 'supply', label: 'Supply' },
  { id: 'withdraw', label: 'Withdraw' },
  { id: 'borrow', label: 'Borrow' },
  { id: 'repay', label: 'Repay' },
  { id: 'collateral', label: 'Collateral' },
]

const LABELS: Record<MarketAction, string> = {
  supply: 'Supply',
  withdraw: 'Withdraw',
  borrow: 'Borrow',
  repay: 'Repay',
  depositCollateral: 'Add collateral',
  withdrawCollateral: 'Remove collateral',
}

const PULLS_TOKENS: MarketAction[] = ['supply', 'depositCollateral', 'repay']
const PERCENTS = [25, 50, 75, 100]
/** Arc uses USDC for gas, so USDC actions keep a little behind. */
const GAS_RESERVE = 1_000_000n

interface Props {
  token: Token
  initialAction: MarketAction
  market: MarketData
  account?: AccountData
  isConnected: boolean
  onClose: () => void
  onRefetch: () => void
}

export function ActionSheet({ token, initialAction, market, account, isConnected, onClose, onRefetch }: Props) {
  const [action, setAction] = useState<MarketAction>(initialAction)
  const [amount, setAmount] = useState('')
  const [isMax, setIsMax] = useState(false)
  const { phase, txHash, error, run, reset } = useMarketAction(onRefetch)

  const [desktop] = useState(() => window.matchMedia('(min-width: 640px)').matches)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const tab: TabId = action === 'depositCollateral' || action === 'withdrawCollateral' ? 'collateral' : action
  const snap = token.symbol === 'USDC' ? market.usdc : market.eurc
  const price = market.eurcPrice
  const mine = account ? positionOf(account.position, token.symbol) : undefined
  const p = account?.position
  const busy = phase !== 'idle' && phase !== 'success' && phase !== 'error'

  const max = useMemo(() => {
    if (!account || !mine || !p) return 0n
    const bal = account.balances[token.symbol]
    const reserve = token.symbol === 'USDC' ? GAS_RESERVE : 0n
    const spendable = bal > reserve ? bal - reserve : 0n
    switch (action) {
      case 'supply':
      case 'depositCollateral':
        return spendable
      case 'withdraw':
        return account.maxWithdrawable[token.symbol]
      case 'withdrawCollateral': {
        if (p.totalDebtValue === 0n) return mine.collateral
        const required = (p.totalDebtValue * 5n) / 4n + 1n
        const free = p.totalCollateralValue > required ? p.totalCollateralValue - required : 0n
        const raw = fromValue(token.symbol, free, price)
        return raw < mine.collateral ? raw : mine.collateral
      }
      case 'borrow': {
        const cap = (fromValue(token.symbol, p.borrowCapacityValue, price) * 99n) / 100n
        return cap < snap.liquidity ? cap : snap.liquidity
      }
      case 'repay':
        return spendable < mine.debt ? spendable : mine.debt
    }
  }, [account, action, mine, p, price, snap.liquidity, token.symbol])

  const raw = parseInput(amount, token.decimals)
  const hasAmount = raw !== null && raw > 0n
  const tooMuch = hasAmount && raw > max

  const projection = useMemo(() => {
    if (!p) return undefined
    const v = hasAmount ? toValue(token.symbol, raw, price) : 0n
    let coll = p.totalCollateralValue
    let debt = p.totalDebtValue
    if (action === 'depositCollateral') coll += v
    if (action === 'withdrawCollateral') coll = coll > v ? coll - v : 0n
    if (action === 'borrow') debt += v
    if (action === 'repay') debt = debt > v ? debt - v : 0n
    return { now: projectedHealth(p.totalCollateralValue, p.totalDebtValue), next: projectedHealth(coll, debt) }
  }, [action, hasAmount, p, price, raw, token.symbol])

  const pausedBlock = market.paused && (action === 'supply' || action === 'borrow')
  const canSubmit = isConnected && hasAmount && !tooMuch && !busy && !pausedBlock
  const showHealth = ['depositCollateral', 'withdrawCollateral', 'borrow', 'repay'].includes(action)

  const submit = () => {
    if (!hasAmount || !account || !mine) return
    const fullRepay = action === 'repay' && isMax && account.balances[token.symbol] >= mine.debt
    const approveAmount = !PULLS_TOKENS.includes(action)
      ? 0n
      : fullRepay
        ? mine.debt + mine.debt / 1000n + 1000n
        : raw
    const label = `${LABELS[action]} confirmed`
    const detail = `${amount} ${token.symbol}`
    void run({
      token,
      action,
      amount: raw,
      contractAmount: fullRepay ? MAX_UINT256 : undefined,
      approveAmount,
      allowance: account.allowances[token.symbol],
    }).then((ok) => {
      if (ok) toast.success(label, { description: detail })
    })
  }

  const clearInput = () => {
    setAmount('')
    setIsMax(false)
    reset()
  }

  const pickTab = (id: TabId) => {
    setAction(id === 'collateral' ? 'depositCollateral' : id)
    clearInput()
  }

  const setPercent = (pct: number) => {
    if (max === 0n) return
    const next = pct === 100 ? max : (max * BigInt(pct)) / 100n
    setAmount(toInput(next, token.decimals))
    setIsMax(pct === 100)
    if (phase === 'success' || phase === 'error') reset()
  }

  const sliderValue = action === 'borrow' && max > 0n && raw ? Number((raw * 1000n) / max) : 0

  const tagline: Record<MarketAction, string> = {
    supply: `Earn ${fmtRate(snap.supplyApr)} APR`,
    withdraw: `Available ${fmt(max, token.decimals)} ${token.symbol}`,
    borrow: `${fmtRate(snap.borrowApr)} APR · up to 80% of collateral`,
    repay: `Debt ${mine ? fmt(mine.debt, token.decimals) : '—'} ${token.symbol}`,
    depositCollateral: 'Backs your borrows. Earns no interest.',
    withdrawCollateral: 'Keeps a safe buffer above your debt.',
  }

  const statusLabel: Record<string, string> = {
    switching: 'Switching network',
    approving: 'Approve in wallet',
    'confirming-approval': 'Confirming approval',
    submitting: 'Confirm in wallet',
    confirming: 'Confirming',
  }

  const healthColor = (n: number) => (n < 1.15 ? 'var(--danger)' : n < 1.5 ? 'var(--warn)' : 'var(--success)')

  return (
    <motion.div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-stretch sm:justify-end"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      onClick={onClose}
    >
      <div className="absolute inset-0" style={{ background: 'rgba(13,27,47,0.45)' }} />
      <motion.section
        role="dialog"
        aria-modal="true"
        aria-label={`${token.symbol} actions`}
        className="relative flex max-h-[94dvh] w-full flex-col overflow-y-auto rounded-t-2xl bg-[var(--panel)] sm:max-h-none sm:w-[440px] sm:rounded-none"
        initial={desktop ? { x: 460 } : { y: 40 }}
        animate={{ x: 0, y: 0 }}
        transition={{ type: 'spring', stiffness: 380, damping: 38 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b px-5 py-4" style={{ borderColor: 'var(--line)' }}>
          <div className="flex items-center gap-3">
            <TokenIcon symbol={token.symbol} size={32} />
            <div>
              <h2 className="display text-lg font-bold leading-tight">{token.symbol}</h2>
              <div className="text-xs" style={{ color: 'var(--subtle)' }}>
                {token.name}
              </div>
            </div>
          </div>
          <button onClick={onClose} aria-label="Close" className="btn btn-soft size-10 !min-h-0 !p-0">
            <X className="size-4" />
          </button>
        </div>

        {isConnected && account && mine && (
          <dl className="num grid grid-cols-3 border-b text-center" style={{ borderColor: 'var(--line)', background: 'var(--panel-2)' }}>
            {[
              ['Wallet', account.balances[token.symbol]],
              ['Supplied', mine.suppliedAssets],
              ['Debt', mine.debt],
            ].map(([label, value]) => (
              <div key={label as string} className="px-2 py-2.5">
                <dt className="cap">{label as string}</dt>
                <dd className="mt-0.5 truncate text-sm font-semibold">{fmt(value as bigint, token.decimals)}</dd>
              </div>
            ))}
          </dl>
        )}

        <div className="flex gap-0.5 border-b px-3" style={{ borderColor: 'var(--line)' }} role="tablist" aria-label="Action">
          {TABS.map((t) => {
            const active = t.id === tab
            return (
              <button
                key={t.id}
                role="tab"
                aria-selected={active}
                disabled={busy}
                onClick={() => pickTab(t.id)}
                className="relative min-h-11 flex-1 px-1 text-[13px] font-semibold disabled:opacity-50"
                style={{ color: active ? 'var(--ink)' : 'var(--subtle)' }}
              >
                {t.label}
                {active && <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full" style={{ background: 'var(--ink)' }} />}
              </button>
            )
          })}
        </div>

        <div className="flex flex-1 flex-col gap-4 p-5">
          {tab === 'collateral' && (
            <div className="grid grid-cols-2 gap-1 rounded-xl p-1" style={{ background: 'var(--soft)' }}>
              {(['depositCollateral', 'withdrawCollateral'] as const).map((a) => (
                <button
                  key={a}
                  disabled={busy}
                  onClick={() => {
                    setAction(a)
                    clearInput()
                  }}
                  className="min-h-9 rounded-lg text-[13px] font-semibold"
                  style={{
                    background: action === a ? 'var(--raised)' : 'transparent',
                    boxShadow: action === a ? '0 1px 2px rgba(18,45,69,0.12)' : undefined,
                    color: action === a ? 'var(--ink)' : 'var(--muted)',
                  }}
                >
                  {a === 'depositCollateral' ? 'Add' : 'Remove'}
                </button>
              ))}
            </div>
          )}

          <div className="field px-4 py-3">
            <div className="flex items-center justify-between text-xs" style={{ color: 'var(--subtle)' }}>
              <span>{tagline[action]}</span>
              <span className="num">{isConnected ? `Max ${fmt(max, token.decimals)}` : ''}</span>
            </div>
            <div className="mt-1 flex items-center gap-3">
              <input
                inputMode="decimal"
                aria-label={`${LABELS[action]} amount`}
                value={amount}
                disabled={busy}
                onChange={(e) => {
                  const v = e.target.value.replace(/[^0-9.]/g, '')
                  if (/^\d*\.?\d*$/.test(v)) {
                    setAmount(v)
                    setIsMax(false)
                    if (phase === 'success' || phase === 'error') reset()
                  }
                }}
                placeholder="0"
                className="display num min-w-0 flex-1 bg-transparent text-4xl font-bold outline-none placeholder:opacity-25"
              />
              <span className="text-sm font-semibold" style={{ color: 'var(--muted)' }}>
                {token.symbol}
              </span>
            </div>
          </div>

          {action === 'borrow' ? (
            <div>
              <input
                type="range"
                min={0}
                max={1000}
                value={sliderValue}
                disabled={busy || max === 0n}
                aria-label="Borrow amount as a share of your limit"
                onChange={(e) => {
                  const pct = BigInt(e.target.value)
                  setAmount(pct === 0n ? '' : toInput((max * pct) / 1000n, token.decimals))
                  setIsMax(false)
                }}
              />
              <div className="mt-1.5 flex justify-between text-[11px]" style={{ color: 'var(--subtle)' }}>
                <span>Safe</span>
                <span>Limit</span>
              </div>
            </div>
          ) : (
            <div className="flex gap-2">
              {PERCENTS.map((pct) => (
                <button key={pct} className="chip flex-1" disabled={busy || max === 0n} onClick={() => setPercent(pct)}>
                  {pct === 100 ? 'Max' : `${pct}%`}
                </button>
              ))}
            </div>
          )}

          <dl className="flex flex-col gap-2 text-sm">
            {showHealth && projection && (
              <div className="flex justify-between">
                <dt style={{ color: 'var(--muted)' }}>Health factor</dt>
                <dd className="num flex items-center gap-1.5 font-semibold">
                  {fmtHealthNumber(projection.now)}
                  <ArrowRight className="size-3.5" style={{ color: 'var(--subtle)' }} />
                  <span style={{ color: hasAmount ? healthColor(projection.next) : 'var(--ink)' }}>
                    {fmtHealthNumber(projection.next)}
                  </span>
                </dd>
              </div>
            )}
            {(action === 'borrow' || action === 'withdraw') && (
              <div className="flex justify-between">
                <dt style={{ color: 'var(--muted)' }}>Pool liquidity</dt>
                <dd className="num font-semibold">
                  {fmt(snap.liquidity, token.decimals)} {token.symbol}
                </dd>
              </div>
            )}
          </dl>

          {token.symbol === 'USDC' && PULLS_TOKENS.includes(action) && (
            <p className="text-xs" style={{ color: 'var(--subtle)' }}>
              1 USDC stays in your wallet for gas.
            </p>
          )}

          {isConnected && action === 'borrow' && max === 0n && !busy && (
            <button onClick={() => pickTab('collateral')} className="btn btn-soft btn-sm self-start">
              Add collateral first
            </button>
          )}

          {(tooMuch || pausedBlock || (phase === 'error' && error)) && (
            <p className="text-sm font-medium" style={{ color: pausedBlock ? 'var(--warn)' : 'var(--danger)' }} role="alert">
              {pausedBlock
                ? 'Market is paused.'
                : tooMuch
                  ? `Above your max of ${fmt(max, token.decimals)} ${token.symbol}.`
                  : error}
            </p>
          )}

          <div className="mt-auto pb-16 pt-2">
            {phase === 'success' ? (
              <div className="rounded-xl p-4" style={{ background: 'var(--success-bg)' }}>
                <div className="flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--success)' }}>
                  <CheckCircle2 className="size-4" />
                  {LABELS[action]} confirmed
                </div>
                <div className="mt-3 flex gap-2">
                  {txHash && (
                    <a
                      href={buildTxExplorerUrl(CHAIN_ID, txHash)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-soft btn-sm flex-1"
                    >
                      Explorer <ExternalLink className="size-3" />
                    </a>
                  )}
                  <button onClick={clearInput} className="btn btn-primary btn-sm flex-1">
                    Done
                  </button>
                </div>
              </div>
            ) : !isConnected ? (
              <ConnectKitButton.Custom>
                {({ show }) => (
                  <button onClick={show} className="btn btn-primary w-full">
                    Connect wallet
                  </button>
                )}
              </ConnectKitButton.Custom>
            ) : (
              <button disabled={!canSubmit} onClick={submit} className="btn btn-primary w-full">
                {busy ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
                    {statusLabel[phase]}
                  </>
                ) : (
                  `${LABELS[action]} ${token.symbol}`
                )}
              </button>
            )}
          </div>
        </div>
      </motion.section>
    </motion.div>
  )
}
