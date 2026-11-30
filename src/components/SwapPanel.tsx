import { useCallback, useEffect, useRef, useState } from 'react'
import type { SwapEstimate } from '@circle-fin/app-kit'
import type { EIP1193Provider } from 'viem'
import { ConnectKitButton } from 'connectkit'
import { ArrowDownUp, ExternalLink, Loader2 } from 'lucide-react'
import { useAccount, useSwitchChain } from 'wagmi'
import { TokenIcon } from '@/components/Brand'
import { fmt, parseInput, parseOnchainError, toInput } from '@/lib/format'
import { CHAIN_ID, EURC, TOKENS, USDC, type Symbol } from '@/lib/meridian'
import { buildTxExplorerUrl } from '@/onchain-facts'

const SLIPPAGES = [50, 100, 300]
const PERCENTS = [25, 50, 75, 100]
const GAS_RESERVE = 1_000_000n
const HISTORY_KEY = 'meridian-swaps'

interface SwapRecord {
  id: string
  account: string
  tokenIn: string
  tokenOut: string
  amountIn: string
  amountOut?: string
  txHash?: string
  at: number
}

function readHistory(): SwapRecord[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(HISTORY_KEY) ?? '[]')
    return Array.isArray(parsed) ? (parsed as SwapRecord[]) : []
  } catch {
    return []
  }
}

let kitPromise: Promise<{
  kit: InstanceType<typeof import('@circle-fin/app-kit').AppKit>
  createAdapter: typeof import('@circle-fin/adapter-viem-v2').createViemAdapterFromProvider
}> | null = null

function loadKit() {
  kitPromise ??= Promise.all([import('@circle-fin/app-kit'), import('@circle-fin/adapter-viem-v2')]).then(
    ([{ AppKit }, { createViemAdapterFromProvider }]) => ({
      kit: new AppKit(),
      createAdapter: createViemAdapterFromProvider,
    }),
  )
  return kitPromise
}

function ago(ts: number) {
  const s = Math.max(1, Math.floor((Date.now() - ts) / 1000))
  if (s < 60) return `${s}s ago`
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  return `${Math.floor(s / 86400)}d ago`
}

interface Props {
  balances?: { USDC: bigint; EURC: bigint }
  onSwapped: () => void
}

export function SwapPanel({ balances, onSwapped }: Props) {
  const { address, chainId, connector, isConnected } = useAccount()
  const { switchChainAsync, isPending: switching } = useSwitchChain()

  const [from, setFrom] = useState<Symbol>('USDC')
  const [amount, setAmount] = useState('')
  const [slippage, setSlippage] = useState(100)
  const [quoted, setQuoted] = useState<{ key: string; estimate?: SwapEstimate; error?: string } | null>(null)
  const [quoting, setQuoting] = useState(false)
  const [swapping, setSwapping] = useState(false)
  const [error, setError] = useState<string | undefined>()
  const [history, setHistory] = useState<SwapRecord[]>(readHistory)
  const requestId = useRef(0)

  const to: Symbol = from === 'USDC' ? 'EURC' : 'USDC'
  const fromToken = from === 'USDC' ? USDC : EURC
  const onArc = chainId === CHAIN_ID
  const raw = parseInput(amount, fromToken.decimals)
  const balance = balances ? balances[from] : undefined
  const spendable =
    balance === undefined ? 0n : from === 'USDC' ? (balance > GAS_RESERVE ? balance - GAS_RESERVE : 0n) : balance
  const overBalance = raw !== null && raw > spendable

  const quoteKey = `${from}:${amount}:${slippage}:${address ?? ''}`
  const estimate = quoted?.key === quoteKey ? (quoted.estimate ?? null) : null
  const quoteError = quoted?.key === quoteKey ? quoted.error : undefined

  const getAdapter = useCallback(async () => {
    if (!connector) throw new Error('Wallet not connected')
    const { createAdapter } = await loadKit()
    const provider = (await connector.getProvider()) as EIP1193Provider
    return createAdapter({ provider })
  }, [connector])

  // Quoting moves no funds; only the Swap button does.
  useEffect(() => {
    if (!isConnected || !onArc || raw === null || raw <= 0n || overBalance) return
    const id = ++requestId.current
    const quote = async () => {
      setQuoting(true)
      try {
        const [{ kit }, adapter] = await Promise.all([loadKit(), getAdapter()])
        const next = await kit.estimateSwap({
          from: { adapter, chain: 'Arc_Testnet' },
          tokenIn: from,
          tokenOut: to,
          amountIn: amount,
          config: { slippageBps: slippage },
        })
        if (id === requestId.current) setQuoted({ key: quoteKey, estimate: next })
      } catch (e) {
        if (id === requestId.current) setQuoted({ key: quoteKey, error: parseOnchainError(e) })
      } finally {
        if (id === requestId.current) setQuoting(false)
      }
    }
    const timer = setTimeout(() => void quote(), 500)
    return () => clearTimeout(timer)
  }, [amount, from, to, slippage, isConnected, onArc, raw, overBalance, getAdapter, quoteKey])

  const executeSwap = async () => {
    if (!estimate || !address) return
    setSwapping(true)
    setError(undefined)
    try {
      const [{ kit }, adapter] = await Promise.all([loadKit(), getAdapter()])
      const res = await kit.swap({
        from: { adapter, chain: 'Arc_Testnet' },
        tokenIn: from,
        tokenOut: to,
        amountIn: amount,
        config: { slippageBps: slippage },
      })
      const record: SwapRecord = {
        id: res.txHash ?? String(Date.now()),
        account: address.toLowerCase(),
        tokenIn: res.tokenIn,
        tokenOut: res.tokenOut,
        amountIn: res.amountIn,
        amountOut: res.amountOut,
        txHash: res.txHash,
        at: Date.now(),
      }
      const next = [record, ...readHistory()].slice(0, 30)
      localStorage.setItem(HISTORY_KEY, JSON.stringify(next))
      setHistory(next)
      setAmount('')
      onSwapped()
    } catch (e) {
      const message = parseOnchainError(e)
      if (message !== 'Transaction cancelled.') setError(message)
    } finally {
      setSwapping(false)
    }
  }

  const flip = () => {
    setFrom(to)
    setAmount('')
    setError(undefined)
  }

  const out = estimate?.estimatedOutput
  const outNum = out ? Number(out.amount) : 0
  const minReceived = out ? (outNum * (1 - slippage / 10000)).toFixed(4) : null
  const routeName = estimate?.route?.steps?.[0]?.toolName
  const mine = history.filter((h) => address && h.account === address.toLowerCase()).slice(0, 6)
  const message = error ?? quoteError

  return (
    <div className="mx-auto grid w-full max-w-[1000px] items-start gap-4 lg:grid-cols-[480px_1fr]">
      <section className="panel p-5" aria-label="Swap">
        <div className="field px-4 py-3">
          <div className="flex items-center justify-between text-xs" style={{ color: 'var(--subtle)' }}>
            <span>You pay</span>
            <span className="num">{balance === undefined ? '' : `Balance ${fmt(balance, fromToken.decimals)}`}</span>
          </div>
          <div className="mt-1 flex items-center gap-3">
            <input
              inputMode="decimal"
              aria-label="Amount to swap"
              value={amount}
              disabled={swapping}
              onChange={(e) => {
                const v = e.target.value.replace(/[^0-9.]/g, '')
                if (/^\d*\.?\d*$/.test(v)) {
                  setAmount(v)
                  setError(undefined)
                }
              }}
              placeholder="0"
              className="display num min-w-0 flex-1 bg-transparent text-4xl font-bold outline-none placeholder:opacity-25"
            />
            <div className="flex items-center gap-2 rounded-full bg-[var(--raised)] py-1.5 pl-1.5 pr-3.5" style={{ border: '1px solid var(--line)' }}>
              <TokenIcon symbol={from} size={24} />
              <span className="text-sm font-bold">{from}</span>
            </div>
          </div>
        <div className="mt-3 flex gap-2">
          {PERCENTS.map((pct) => (
            <button
              key={pct}
              className="chip flex-1"
              disabled={!isConnected || spendable === 0n || swapping}
              onClick={() => setAmount(toInput(pct === 100 ? spendable : (spendable * BigInt(pct)) / 100n, fromToken.decimals))}
            >
              {pct === 100 ? 'Max' : `${pct}%`}
            </button>
          ))}
        </div>
        </div>

        <div className="relative z-10 -my-3 flex justify-center">
          <button
            onClick={flip}
            disabled={swapping}
            aria-label="Reverse direction"
            className="flex size-10 items-center justify-center rounded-full bg-[var(--raised)] transition-transform hover:rotate-180 disabled:opacity-50"
            style={{ border: '1px solid var(--line-strong)' }}
          >
            <ArrowDownUp className="size-4" />
          </button>
        </div>

        <div className="field px-4 py-3">
          <div className="text-xs" style={{ color: 'var(--subtle)' }}>
            You receive
          </div>
          <div className="mt-1 flex items-center gap-3">
            <div className="display num min-w-0 flex-1 truncate text-4xl font-bold" style={{ opacity: out ? 1 : 0.25 }}>
              {quoting ? '…' : out ? out.amount : '0'}
            </div>
            <div className="flex items-center gap-2 rounded-full bg-[var(--raised)] py-1.5 pl-1.5 pr-3.5" style={{ border: '1px solid var(--line)' }}>
              <TokenIcon symbol={to} size={24} />
              <span className="text-sm font-bold">{to}</span>
            </div>
          </div>
        </div>

        <div className="mt-4 flex items-center justify-between text-sm">
          <span style={{ color: 'var(--muted)' }}>Slippage</span>
          <div className="flex gap-1.5">
            {SLIPPAGES.map((s) => (
              <button
                key={s}
                disabled={swapping}
                onClick={() => setSlippage(s)}
                className="chip num"
                style={slippage === s ? { background: 'var(--ink)', color: 'var(--on-ink)' } : undefined}
                aria-pressed={slippage === s}
              >
                {s / 100}%
              </button>
            ))}
          </div>
        </div>

        {estimate && out && raw !== null && raw > 0n && (
          <dl className="num mt-3 flex flex-col gap-1.5 border-t pt-3 text-sm" style={{ borderColor: 'var(--line)' }}>
            <div className="flex justify-between">
              <dt style={{ color: 'var(--muted)' }}>Rate</dt>
              <dd className="font-semibold">
                1 {from} = {(outNum / Number(amount)).toFixed(4)} {to}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt style={{ color: 'var(--muted)' }}>Min received</dt>
              <dd className="font-semibold">
                {minReceived} {to}
              </dd>
            </div>
            {routeName && (
              <div className="flex justify-between">
                <dt style={{ color: 'var(--muted)' }}>Route</dt>
                <dd className="font-semibold">
                  {from} → {routeName} → {to}
                </dd>
              </div>
            )}
            {(estimate.fees ?? []).map((fee, i) => (
              <div className="flex justify-between" key={`${fee.type}-${i}`}>
                <dt className="capitalize" style={{ color: 'var(--muted)' }}>
                  {fee.type === 'gas' ? 'Network fee' : 'Swap fee'}
                </dt>
                <dd className="font-semibold">
                  {fee.amount ?? '0'} {fee.token}
                </dd>
              </div>
            ))}
          </dl>
        )}

        {(message || overBalance) && (
          <p className="mt-3 text-sm font-medium" style={{ color: 'var(--danger)' }} role="alert">
            {overBalance ? `Above your available ${from}.` : message}
          </p>
        )}

        <div className="mt-4">
          {!isConnected ? (
            <ConnectKitButton.Custom>
              {({ show }) => (
                <button onClick={show} className="btn btn-primary w-full">
                  Connect wallet
                </button>
              )}
            </ConnectKitButton.Custom>
          ) : !onArc ? (
            <button onClick={() => void switchChainAsync({ chainId: CHAIN_ID })} disabled={switching} className="btn btn-primary w-full">
              Switch to Arc Testnet
            </button>
          ) : (
            <button disabled={!estimate || swapping || quoting} onClick={() => void executeSwap()} className="btn btn-primary w-full">
              {swapping ? (
                <>
                  <Loader2 className="size-4 animate-spin" /> Confirm in wallet
                </>
              ) : quoting ? (
                'Getting quote'
              ) : estimate ? (
                `Swap ${from} to ${to}`
              ) : (
                'Enter an amount'
              )}
            </button>
          )}
        </div>
        <p className="mt-3 text-center text-[11px]" style={{ color: 'var(--subtle)' }}>
          Quotes are estimates. Routed by Circle swap providers.
        </p>
      </section>

      <div className="flex flex-col gap-4">
      <section className="panel p-5" aria-label="Balances">
        <h2 className="display text-lg font-bold">Balances</h2>
        <ul className="mt-2 divide-y" style={{ borderColor: 'var(--line)' }}>
          {TOKENS.map((t) => (
            <li key={t.symbol} className="flex items-center gap-3 py-3" style={{ borderColor: 'var(--line)' }}>
              <TokenIcon symbol={t.symbol} size={32} />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-bold">{t.symbol}</div>
                <div className="text-xs" style={{ color: 'var(--subtle)' }}>
                  {t.name}
                </div>
              </div>
              <div className="num text-right text-sm font-semibold">
                {balances ? fmt(balances[t.symbol], t.decimals) : '—'}
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="panel p-5" aria-label="Recent swaps">
        <h2 className="display text-lg font-bold">Your swaps</h2>
        {mine.length === 0 ? (
          <p className="mt-2 text-sm" style={{ color: 'var(--subtle)' }}>
            {isConnected ? 'Nothing yet.' : 'Connect to see them.'}
          </p>
        ) : (
          <ul className="mt-2 divide-y" style={{ borderColor: 'var(--line)' }}>
            {mine.map((s) => (
              <li key={s.id} className="flex items-center gap-3 py-3 text-sm" style={{ borderColor: 'var(--line)' }}>
                <div className="flex -space-x-2">
                  <TokenIcon symbol={s.tokenIn as Symbol} size={24} />
                  <TokenIcon symbol={s.tokenOut as Symbol} size={24} />
                </div>
                <div className="num min-w-0 flex-1">
                  <div className="truncate font-semibold">
                    {s.amountIn} {s.tokenIn} → {s.amountOut ?? '?'} {s.tokenOut}
                  </div>
                  <div className="text-xs" style={{ color: 'var(--subtle)' }}>
                    {ago(s.at)}
                  </div>
                </div>
                {s.txHash && (
                  <a
                    href={buildTxExplorerUrl(CHAIN_ID, s.txHash)}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="View transaction"
                    className="flex size-9 items-center justify-center rounded-full"
                    style={{ color: 'var(--link)' }}
                  >
                    <ExternalLink className="size-4" />
                  </a>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      </div>
    </div>
  )
}
