import { Suspense, lazy, useCallback, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { AlertTriangle, ExternalLink } from 'lucide-react'
import { useAccount } from 'wagmi'
import { ActionSheet } from '@/components/ActionSheet'
import { ActivityFeed } from '@/components/ActivityFeed'
import { AdminPanel } from '@/components/AdminPanel'
import { Header, type Tab } from '@/components/Header'
import { Hero } from '@/components/Hero'
import { HeroArt } from '@/components/HeroArt'
import { MarketsTable } from '@/components/MarketsTable'
import { PositionStrip } from '@/components/PositionStrip'
import { RateCurve } from '@/components/RateCurve'
import { useAccountData, useMarketData } from '@/hooks/useMeridian'
import { MARKET_ADDRESS, USDC, marketExplorerUrl, type MarketAction, type Token } from '@/lib/meridian'

const SwapPanel = lazy(() => import('@/components/SwapPanel').then((m) => ({ default: m.SwapPanel })))

interface Managing {
  token: Token
  action: MarketAction
}

export default function App() {
  const [tab, setTab] = useState<Tab>('markets')
  const [managing, setManaging] = useState<Managing | null>(null)
  const { isConnected } = useAccount()
  const { market, refetch: refetchMarket } = useMarketData()
  const { account, refetch: refetchAccount } = useAccountData()

  const refetchAll = useCallback(() => {
    void refetchMarket()
    void refetchAccount()
  }, [refetchAccount, refetchMarket])

  const manage = useCallback((token: Token, action: MarketAction) => setManaging({ token, action }), [])

  return (
    <div className="min-h-dvh">
      <div className="relative overflow-hidden" style={{ background: 'linear-gradient(160deg, var(--navy) 0%, var(--navy-2) 100%)' }}>
        <HeroArt />
        <div className="relative">
          <Header tab={tab} onTab={setTab} />
          <Hero tab={tab} market={market} onManage={manage} onTab={setTab} />
        </div>
      </div>

      <main className="relative mx-auto -mt-12 w-full max-w-[1240px] px-4 pb-24 sm:px-6">
        {!MARKET_ADDRESS && (
          <div className="panel mb-4 flex items-center gap-3 p-4 text-sm" role="alert">
            <AlertTriangle className="size-5 shrink-0" style={{ color: 'var(--warn)' }} />
            Set VITE_MERIDIAN_MARKET_ADDRESS in .env and restart the dev server.
          </div>
        )}

        <motion.div key={tab} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25, ease: 'easeOut' }}>
        {tab === 'markets' && (
          <div className="flex flex-col gap-4 sm:gap-5">
            <PositionStrip account={account} market={market} isConnected={isConnected} />
            <MarketsTable market={market} account={account} isConnected={isConnected} onManage={manage} />
            <div className="grid gap-4 sm:gap-5 lg:grid-cols-2">
              <RateCurve market={market} />
              <ActivityFeed onSupply={() => manage(USDC, 'supply')} />
            </div>
          </div>
        )}

        {tab === 'swap' && (
          <Suspense fallback={<div className="panel h-96 animate-pulse" aria-label="Loading swap" />}>
            <SwapPanel balances={account?.balances} onSwapped={refetchAll} />
          </Suspense>
        )}

        {tab === 'admin' && <AdminPanel market={market} onRefetch={refetchAll} onSeed={(t) => manage(t, 'supply')} />}
        </motion.div>

        <footer
          className="mt-8 flex flex-wrap items-center justify-between gap-2 pb-12 text-xs"
          style={{ color: 'var(--subtle)' }}
        >
          <span>Arc Testnet. EURC price is set by the market owner.</span>
          {marketExplorerUrl && (
            <a
              href={marketExplorerUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-semibold"
              style={{ color: 'var(--link)' }}
            >
              Contract <ExternalLink className="size-3" />
            </a>
          )}
        </footer>
      </main>

      <AnimatePresence>
        {managing && market && (
          <ActionSheet
            key={`${managing.token.symbol}-${managing.action}`}
            token={managing.token}
            initialAction={managing.action}
            market={market}
            account={account}
            isConnected={isConnected}
            onClose={() => setManaging(null)}
            onRefetch={refetchAll}
          />
        )}
      </AnimatePresence>
    </div>
  )
}
