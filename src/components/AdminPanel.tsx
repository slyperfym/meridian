import { useEffect, useState } from 'react'
import { ExternalLink, Loader2, PauseCircle, PlayCircle, ShieldAlert } from 'lucide-react'
import { useAccount, usePublicClient, useSwitchChain, useWriteContract } from 'wagmi'
import { TokenIcon } from '@/components/Brand'
import type { MarketData } from '@/hooks/useMeridian'
import { parseOnchainError, shortAddress } from '@/lib/format'
import { CHAIN_ID, MARKET_ADDRESS, TOKENS, WAD, marketAbi, type Token } from '@/lib/meridian'
import { buildAddressExplorerUrl, buildTxExplorerUrl } from '@/onchain-facts'
import { parseUnitsExact } from '@/onchain-money'

const MIN_PRICE = (WAD * 8n) / 10n
const MAX_PRICE = (WAD * 13n) / 10n
const INTERVAL_S = 3600n

function useNow(everyMs = 15_000) {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000))
  useEffect(() => {
    const id = setInterval(() => setNow(Math.floor(Date.now() / 1000)), everyMs)
    return () => clearInterval(id)
  }, [everyMs])
  return BigInt(now)
}

function fmtPrice(p: bigint) {
  return (Number((p * 10000n) / WAD) / 10000).toFixed(4)
}

function countdown(seconds: bigint) {
  const m = Number(seconds / 60n) + 1
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`
}

interface Props {
  market?: MarketData
  onRefetch: () => void
  onSeed: (token: Token) => void
}

export function AdminPanel({ market, onRefetch, onSeed }: Props) {
  const { address, chainId } = useAccount()
  const { switchChainAsync } = useSwitchChain()
  const { writeContractAsync } = useWriteContract()
  const publicClient = usePublicClient({ chainId: CHAIN_ID })
  const now = useNow()

  const [price, setPrice] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | undefined>()
  const [lastTx, setLastTx] = useState<`0x${string}` | undefined>()

  if (!market || !MARKET_ADDRESS) {
    return <div className="panel h-64 animate-pulse" aria-label="Loading admin" />
  }

  const isOwner = Boolean(address) && address?.toLowerCase() === market.owner.toLowerCase()
  const nextAllowed = market.lastPriceUpdate + INTERVAL_S
  const wait = nextAllowed > now ? nextAllowed - now : 0n
  const lo = (market.eurcPrice * 99n) / 100n
  const hi = (market.eurcPrice * 101n) / 100n
  const low = lo < MIN_PRICE ? MIN_PRICE : lo
  const high = hi > MAX_PRICE ? MAX_PRICE : hi

  let newPrice: bigint | null = null
  try {
    newPrice = price ? parseUnitsExact(price, 18) : null
  } catch {
    newPrice = null
  }
  const priceOk = newPrice !== null && newPrice >= low && newPrice <= high && newPrice !== market.eurcPrice

  const send = async (label: string, functionName: 'setEurcPrice' | 'pause' | 'unpause' | 'collectReserves', args?: readonly unknown[]) => {
    if (!publicClient || !MARKET_ADDRESS) return
    setBusy(label)
    setError(undefined)
    try {
      if (chainId !== CHAIN_ID) await switchChainAsync({ chainId: CHAIN_ID })
      const hash = await writeContractAsync({
        address: MARKET_ADDRESS,
        abi: marketAbi,
        functionName,
        args: args as never,
        chainId: CHAIN_ID,
      })
      setLastTx(hash)
      const receipt = await publicClient.waitForTransactionReceipt({ hash })
      if (receipt.status !== 'success') throw new Error('reverted')
      onRefetch()
      setPrice('')
    } catch (e) {
      const msg = parseOnchainError(e)
      const m = String((e as { message?: string })?.message ?? '').toLowerCase()
      if (msg !== 'Transaction cancelled.') {
        setError(
          m.includes('nocollectiblereserves')
            ? 'There are no reserves to collect for this asset yet.'
            : m.includes('priceupdatetoosoon')
              ? 'The price can only change once per hour.'
              : msg,
        )
      }
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <section className="panel p-5" aria-label="Market info">
        <h2 className="display text-lg font-bold">Market</h2>
        <dl className="mt-2 divide-y text-sm" style={{ borderColor: 'var(--line)' }}>
          <div className="flex items-center justify-between py-2.5" style={{ borderColor: 'var(--line)' }}>
            <dt style={{ color: 'var(--muted)' }}>Owner</dt>
            <dd>
              <a
                href={buildAddressExplorerUrl(CHAIN_ID, market.owner)}
                target="_blank"
                rel="noopener noreferrer"
                className="mono inline-flex items-center gap-1 font-semibold"
                style={{ color: 'var(--link)' }}
              >
                {shortAddress(market.owner)} <ExternalLink className="size-3" />
              </a>
            </dd>
          </div>
          <div className="flex justify-between py-2.5" style={{ borderColor: 'var(--line)' }}>
            <dt style={{ color: 'var(--muted)' }}>EURC price</dt>
            <dd className="num font-semibold">{fmtPrice(market.eurcPrice)} USDC</dd>
          </div>
          <div className="flex justify-between py-2.5" style={{ borderColor: 'var(--line)' }}>
            <dt style={{ color: 'var(--muted)' }}>Status</dt>
            <dd className="font-semibold" style={{ color: market.paused ? 'var(--warn)' : 'var(--success)' }}>
              {market.paused ? 'Paused' : 'Active'}
            </dd>
          </div>
        </dl>
        {!isOwner && (
          <p className="mt-3 flex items-center gap-2 text-sm" style={{ color: 'var(--muted)' }}>
            <ShieldAlert className="size-4 shrink-0" style={{ color: 'var(--warn)' }} />
            {address ? 'Read-only. This wallet is not the owner.' : 'Connect the owner wallet to edit.'}
          </p>
        )}
      </section>

      <section className="panel p-5" aria-label="Seed the pool">
        <h2 className="display text-lg font-bold">Seed pool</h2>
        <div className="mt-3 grid grid-cols-2 gap-2">
          {TOKENS.map((t) => (
            <button key={t.symbol} onClick={() => onSeed(t)} className="btn btn-soft">
              <TokenIcon symbol={t.symbol} size={20} />
              Supply {t.symbol}
            </button>
          ))}
        </div>
      </section>

      {isOwner && (
        <>
          <section className="panel flex flex-col gap-3 p-5" aria-label="Update EURC price">
            <h2 className="display text-lg font-bold">EURC price</h2>
            <div className="field px-4 py-2.5">
              <div className="num text-xs" style={{ color: 'var(--subtle)' }}>
                Allowed {fmtPrice(low)} to {fmtPrice(high)}
              </div>
              <input
                inputMode="decimal"
                aria-label="New EURC price in USDC"
                value={price}
                onChange={(e) => {
                  const v = e.target.value.replace(/[^0-9.]/g, '')
                  if (/^\d*\.?\d*$/.test(v)) setPrice(v)
                }}
                placeholder={fmtPrice(market.eurcPrice)}
                className="display num w-full bg-transparent text-3xl font-bold outline-none placeholder:opacity-25"
              />
            </div>
            {price && !priceOk && (
              <p className="text-sm font-medium" style={{ color: 'var(--danger)' }} role="alert">
                Outside the allowed range.
              </p>
            )}
            <button
              disabled={!priceOk || wait > 0n || busy !== null}
              onClick={() => newPrice !== null && void send('price', 'setEurcPrice', [newPrice])}
              className="btn btn-primary"
            >
              {busy === 'price' ? (
                <>
                  <Loader2 className="size-4 animate-spin" /> Confirm in wallet
                </>
              ) : wait > 0n ? (
                `Next update in ${countdown(wait)}`
              ) : (
                'Update price'
              )}
            </button>
          </section>

          <section className="panel flex flex-col gap-3 p-5" aria-label="Pause and reserves">
            <h2 className="display text-lg font-bold">Controls</h2>
            <button
              disabled={busy !== null}
              onClick={() => void send('pause', market.paused ? 'unpause' : 'pause')}
              className="btn btn-soft"
            >
              {busy === 'pause' ? (
                <Loader2 className="size-4 animate-spin" />
              ) : market.paused ? (
                <PlayCircle className="size-4" />
              ) : (
                <PauseCircle className="size-4" />
              )}
              {market.paused ? 'Unpause market' : 'Pause market'}
            </button>
            <div className="grid grid-cols-2 gap-2">
              {TOKENS.map((t) => (
                <button
                  key={t.symbol}
                  disabled={busy !== null || !address}
                  onClick={() => address && void send(`reserves-${t.symbol}`, 'collectReserves', [t.address, address])}
                  className="btn btn-soft btn-sm"
                >
                  {busy === `reserves-${t.symbol}` && <Loader2 className="size-4 animate-spin" />}
                  Collect {t.symbol}
                </button>
              ))}
            </div>
          </section>
        </>
      )}

      {error && (
        <p className="text-sm font-medium lg:col-span-2" style={{ color: 'var(--danger)' }} role="alert">
          {error}
        </p>
      )}
      {lastTx && !error && (
        <a
          href={buildTxExplorerUrl(CHAIN_ID, lastTx)}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-xs font-semibold lg:col-span-2"
          style={{ color: 'var(--link)' }}
        >
          Last transaction <ExternalLink className="size-3" />
        </a>
      )}
    </div>
  )
}
